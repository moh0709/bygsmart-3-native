import { describe, it, expect, beforeEach, vi } from 'vitest';
import { InMemoryOutbox } from './memoryOutbox';
import type { OutboxMutation } from './contract';
import {
  flushOnce,
  drain,
  computeBackoffMs,
  requeueInterrupted,
  type MutationResult,
  type MutationTransport,
} from './flusher';

const T0 = '2026-08-06T00:00:00.000Z';
const at = (ms: number) => new Date(new Date(T0).getTime() + ms).toISOString();

const mut = (id: string, extra?: Partial<OutboxMutation>): OutboxMutation => ({
  id,
  entity: 'tasks',
  op: 'upsert',
  data: { id: `row-${id}`, title: id },
  ...extra,
});

/** A transport whose reply is scripted per test; records every batch it was sent. */
class FakeTransport implements MutationTransport {
  batches: OutboxMutation[][] = [];
  constructor(private reply: (m: OutboxMutation[]) => MutationResult[] | Promise<MutationResult[]>) {}
  async send(mutations: OutboxMutation[]): Promise<MutationResult[]> {
    this.batches.push(mutations);
    return this.reply(mutations);
  }
}

describe('computeBackoffMs', () => {
  it('doubles per attempt and caps at max', () => {
    expect(computeBackoffMs(0, 1000, 300_000)).toBe(1000);
    expect(computeBackoffMs(1, 1000, 300_000)).toBe(2000);
    expect(computeBackoffMs(3, 1000, 300_000)).toBe(8000);
    expect(computeBackoffMs(20, 1000, 300_000)).toBe(300_000); // ceiling
  });
});

describe('flushOnce', () => {
  let outbox: InMemoryOutbox;
  beforeEach(() => {
    outbox = new InMemoryOutbox(() => T0);
  });

  it('applied → acked and reconciled with the server row', async () => {
    await outbox.enqueue(mut('a'));
    const reconcile = vi.fn(async () => {});
    const transport = new FakeTransport(() => [
      { id: 'a', status: 'applied', row: { id: 'row-a', updated_at: '2026-08-06T09:00:00Z', title: 'a' } },
    ]);

    const s = await flushOnce(outbox, transport, { now: () => T0, reconcile });

    expect(s).toMatchObject({ sent: 1, applied: 1 });
    expect(await outbox.size()).toBe(0); // dropped from the queue
    expect(reconcile).toHaveBeenCalledWith('tasks', { id: 'row-a', updated_at: '2026-08-06T09:00:00Z', title: 'a' });
  });

  it('duplicate → acked without reconciling (idempotent replay)', async () => {
    await outbox.enqueue(mut('a'));
    const reconcile = vi.fn(async () => {});
    const transport = new FakeTransport(() => [{ id: 'a', status: 'duplicate' }]);

    const s = await flushOnce(outbox, transport, { now: () => T0, reconcile });

    expect(s.applied).toBe(1);
    expect(await outbox.size()).toBe(0);
    expect(reconcile).not.toHaveBeenCalled();
  });

  it('conflict and forbidden park the entry, keeping the server row', async () => {
    await outbox.enqueue(mut('a'));
    await outbox.enqueue(mut('b'));
    const transport = new FakeTransport(() => [
      { id: 'a', status: 'conflict', error: 'baseVersion mismatch', row: { id: 'row-a', title: 'server' } },
      { id: 'b', status: 'forbidden', error: 'module revoked' },
    ]);

    const s = await flushOnce(outbox, transport, { now: () => T0 });

    expect(s.conflicts).toBe(2);
    expect((await outbox.get('a'))?.status).toBe('conflict');
    expect((await outbox.get('a'))?.conflictRow).toEqual({ id: 'row-a', title: 'server' });
    expect((await outbox.get('b'))?.status).toBe('conflict');
    expect(await outbox.nextBatch(at(10 * 60_000), 10)).toEqual([]); // never re-sent automatically
  });

  it('transient error → backed off, then retried once the window passes', async () => {
    await outbox.enqueue(mut('a'));
    const transport = new FakeTransport((m) =>
      m.map((x) => ({ id: x.id, status: 'error' as const, error: 'db timeout' })),
    );

    const s1 = await flushOnce(outbox, transport, { now: () => T0 });
    expect(s1.failed).toBe(1);
    const failed = await outbox.get('a');
    expect(failed?.status).toBe('failed');
    expect(failed?.attempts).toBe(1);
    expect(failed?.nextAttemptAt).toBe(at(1000)); // base delay

    // Too soon: nothing sent.
    const s2 = await flushOnce(outbox, transport, { now: () => at(500) });
    expect(s2.sent).toBe(0);
    expect(transport.batches).toHaveLength(1);

    // After the window: retried, attempts climb, next window doubles.
    const s3 = await flushOnce(outbox, transport, { now: () => at(1000) });
    expect(s3.sent).toBe(1);
    expect((await outbox.get('a'))?.attempts).toBe(2);
    expect((await outbox.get('a'))?.nextAttemptAt).toBe(at(1000 + 2000));
  });

  it('whole-batch transport failure fails every entry with backoff', async () => {
    await outbox.enqueue(mut('a'));
    await outbox.enqueue(mut('b'));
    const transport = new FakeTransport(() => {
      throw new Error('offline');
    });

    const s = await flushOnce(outbox, transport, { now: () => T0 });

    expect(s).toMatchObject({ sent: 2, failed: 2 });
    expect((await outbox.get('a'))?.lastError).toBe('offline');
    expect((await outbox.get('b'))?.status).toBe('failed');
  });

  it('holds a dependent back while its dependency is not in the same batch', async () => {
    await outbox.enqueue(mut('dep'));
    await outbox.enqueue(mut('child', { dependsOn: ['dep'] }));
    // Park the dependency in backoff so it is NOT eligible this pass.
    await outbox.markFailed('dep', 'x', at(60_000));

    const sent: OutboxMutation[][] = [];
    const transport = new FakeTransport((m) => {
      sent.push(m);
      return m.map((x) => ({ id: x.id, status: 'applied' as const }));
    });

    // 'child' is eligible but its dep is owed and not in the batch → held back.
    const s = await flushOnce(outbox, transport, { now: () => T0 });
    expect(s.sent).toBe(0);
    expect(sent).toHaveLength(0);
    expect((await outbox.get('child'))?.status).toBe('pending'); // untouched, tries again later
  });

  it('ships dependency and dependent together in one batch, dependency first', async () => {
    await outbox.enqueue(mut('dep'));
    await outbox.enqueue(mut('child', { dependsOn: ['dep'] }));
    let seenOrder: string[] = [];
    const transport = new FakeTransport((m) => {
      seenOrder = m.map((x) => x.id);
      return m.map((x) => ({ id: x.id, status: 'applied' as const }));
    });

    const s = await flushOnce(outbox, transport, { now: () => T0 });
    expect(s.applied).toBe(2);
    expect(seenOrder).toEqual(['dep', 'child']); // FIFO = dependency-first
  });

  it('caps the batch at batchSize', async () => {
    for (const id of ['a', 'b', 'c']) await outbox.enqueue(mut(id));
    const transport = new FakeTransport((m) => m.map((x) => ({ id: x.id, status: 'applied' as const })));
    const s = await flushOnce(outbox, transport, { now: () => T0, batchSize: 2 });
    expect(s.sent).toBe(2);
    expect(await outbox.size()).toBe(1); // one still queued
  });

  it('dead-letters an entry once it exhausts maxAttempts', async () => {
    await outbox.enqueue(mut('a'));
    const transport = new FakeTransport((m) => m.map((x) => ({ id: x.id, status: 'error' as const })));

    await flushOnce(outbox, transport, { now: () => T0, maxAttempts: 2 }); // attempts 0→1, failed
    const s2 = await flushOnce(outbox, transport, { now: () => at(1000), maxAttempts: 2 }); // 1→2, dead-letter

    expect(s2.deadLettered).toBe(1);
    const dead = await outbox.get('a');
    expect(dead?.status).toBe('conflict');
    expect(dead?.lastError).toContain('dead-lettered');
  });
});

describe('several edits to one row before it syncs', () => {
  // A fake server with the real optimistic-concurrency rule: a create needs no version,
  // an update only lands when baseVersion equals the row's current updated_at.
  const server = () => {
    const rows = new Map<string, Record<string, unknown>>();
    let tick = 0;
    const transport = new FakeTransport((batch) =>
      batch.map((m): MutationResult => {
        const id = String(m.data.id);
        const cur = rows.get(id);
        if (m.baseVersion !== undefined && cur?.updated_at !== m.baseVersion) {
          return { id: m.id, status: 'conflict', row: cur };
        }
        const row = { ...cur, ...m.data, updated_at: `server-${++tick}` };
        if (m.op === 'delete') rows.delete(id);
        else rows.set(id, row);
        return { id: m.id, status: 'applied', row };
      }),
    );
    return { rows, transport };
  };

  let outbox: InMemoryOutbox;
  beforeEach(() => {
    outbox = new InMemoryOutbox(() => T0);
  });

  /** What upsertRow enqueues: the row stamped locally, based on the previous local stamp. */
  const edit = (id: string, stamp: string, base: string | undefined, title: string) =>
    outbox.enqueue({
      id,
      entity: 'tasks',
      op: 'upsert',
      data: { id: 'r1', title, updated_at: stamp },
      ...(base ? { baseVersion: base } : {}),
    });

  it('create + two edits all land, in order, without conflicting with each other', async () => {
    await edit('m1', 'local-1', undefined, 'first');
    await edit('m2', 'local-2', 'local-1', 'second');
    await edit('m3', 'local-3', 'local-2', 'third');
    const { rows, transport } = server();

    const s = await drain(outbox, transport, { now: () => T0 });

    expect(s).toMatchObject({ applied: 3, conflicts: 0 });
    expect(await outbox.size()).toBe(0);
    expect(rows.get('r1')?.title).toBe('third');
  });

  it('create + delete lands the delete', async () => {
    await edit('m1', 'local-1', undefined, 'first');
    await outbox.enqueue({ id: 'm2', entity: 'tasks', op: 'delete', data: { id: 'r1' }, baseVersion: 'local-1' });
    const { rows, transport } = server();

    const s = await drain(outbox, transport, { now: () => T0 });

    expect(s).toMatchObject({ applied: 2, conflicts: 0 });
    expect(rows.has('r1')).toBe(false);
  });

  it('does not reconcile an older edit over a newer queued one', async () => {
    await edit('m1', 'local-1', undefined, 'first');
    await edit('m2', 'local-2', 'local-1', 'second');
    const { transport } = server();
    const reconcile = vi.fn(async () => {});

    await drain(outbox, transport, { now: () => T0, reconcile });

    expect(reconcile).toHaveBeenCalledTimes(1);
    expect(reconcile).toHaveBeenCalledWith('tasks', expect.objectContaining({ title: 'second' }));
  });

  it('still conflicts when someone else changed the row', async () => {
    await edit('m1', 'local-1', 'server-old', 'mine');
    const { rows, transport } = server();
    rows.set('r1', { id: 'r1', title: 'theirs', updated_at: 'server-new' });

    const s = await drain(outbox, transport, { now: () => T0 });

    expect(s).toMatchObject({ applied: 0, conflicts: 1 });
    expect(rows.get('r1')?.title).toBe('theirs');
  });

  it('requeues writes that were in flight when the app was killed', async () => {
    await edit('m1', 'local-1', undefined, 'first');
    await edit('m2', 'local-2', 'local-1', 'second');
    await outbox.markSending(['m1']); // killed here, no reply ever processed
    const { rows, transport } = server();

    expect((await drain(outbox, transport, { now: () => T0 })).sent).toBe(0);
    expect(await requeueInterrupted(outbox)).toBe(1);
    await drain(outbox, transport, { now: () => T0 });

    expect(await outbox.size()).toBe(0);
    expect(rows.get('r1')?.title).toBe('second');
  });

  it('sends edits to different rows together', async () => {
    await outbox.enqueue(mut('a'));
    await outbox.enqueue(mut('b'));
    const { transport } = server();
    await flushOnce(outbox, transport, { now: () => T0 });
    expect(transport.batches[0]).toHaveLength(2);
  });
});

describe('drain', () => {
  it('flushes repeatedly until the queue is empty', async () => {
    const outbox = new InMemoryOutbox(() => T0);
    for (const id of ['a', 'b', 'c', 'd', 'e']) await outbox.enqueue(mut(id));
    const transport = new FakeTransport((m) => m.map((x) => ({ id: x.id, status: 'applied' as const })));

    const total = await drain(outbox, transport, { now: () => T0, batchSize: 2 });

    expect(total.applied).toBe(5);
    expect(await outbox.size()).toBe(0);
    expect(transport.batches.map((b) => b.length)).toEqual([2, 2, 1]); // three passes
  });

  it('stops when only backed-off / conflict entries remain', async () => {
    const outbox = new InMemoryOutbox(() => T0);
    await outbox.enqueue(mut('a'));
    const transport = new FakeTransport((m) => m.map((x) => ({ id: x.id, status: 'error' as const })));

    const total = await drain(outbox, transport, { now: () => T0 });

    expect(total.failed).toBe(1);
    expect(transport.batches).toHaveLength(1); // second pass finds nothing eligible → stops
    expect(await outbox.size()).toBe(1);
  });
});
