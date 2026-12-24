import { describe, it, expect } from 'vitest';
import { queueCounts, reach, UnreachableError } from './reach';
import { InMemoryOutbox } from './outbox/memoryOutbox';
import { flushOnce } from './outbox/flusher';
import { createHttpMutationTransport } from './outbox/httpTransport';

const answer = (status: number, body: unknown = {}): Response =>
  ({ ok: status < 300, status, json: async () => body }) as unknown as Response;

describe('reach', () => {
  it('calls a request that never got an answer unreachable, whatever the platform words it as', async () => {
    for (const message of ['Failed to fetch', 'Network request failed', 'Load failed']) {
      await expect(reach(() => Promise.reject(new TypeError(message)))).rejects.toBeInstanceOf(UnreachableError);
    }
  });

  it('treats a gateway in front of a dead server the same way', async () => {
    await expect(reach(async () => answer(503))).rejects.toBeInstanceOf(UnreachableError);
  });

  it('passes on real answers, also errors: those are not "offline"', async () => {
    for (const status of [200, 401, 403, 500]) expect((await reach(async () => answer(status))).status).toBe(status);
  });
});

describe('queueCounts', () => {
  const flushWith = async (fetchFn: () => Promise<Response>): Promise<{ pending: number; failed: number }> => {
    const outbox = new InMemoryOutbox();
    await outbox.enqueue({ id: 'm1', entity: 'tasks', op: 'upsert', data: { id: 't1' } });
    const transport = createHttpMutationTransport({ baseUrl: 'http://x/api', getToken: () => 't', fetchFn });
    await flushOnce(outbox, transport, { now: () => '2026-12-24T08:00:00.000Z' });
    return queueCounts(await outbox.all());
  };

  it('a write that waits for a connection is queued, not failed', async () => {
    expect(await flushWith(() => Promise.reject(new TypeError('Failed to fetch')))).toEqual({ pending: 1, failed: 0 });
  });

  it('a write the server turned down is failed', async () => {
    expect(await flushWith(async () => answer(500))).toEqual({ pending: 1, failed: 1 });
  });
});
