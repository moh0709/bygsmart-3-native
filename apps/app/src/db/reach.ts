// "No server to talk to" is an ordinary state for an offline-first app, and a different one
// from "the server answered with an error". The HTTP transports mark the first with
// UnreachableError so the UI can say the work is saved on the device instead of alarming.
import type { OutboxEntry } from './outbox/contract';

const UNREACHABLE = 'server unreachable';

export class UnreachableError extends Error {
  constructor() {
    super(UNREACHABLE);
    this.name = 'UnreachableError';
  }
}

/** A gateway answering for a server that is down is the same thing to the user. */
const GATEWAY_DOWN = new Set([502, 503, 504]);

/** Run a request; one that never got an answer from the server throws UnreachableError. */
export async function reach(request: () => Promise<Response>): Promise<Response> {
  let res: Response;
  try {
    res = await request();
  } catch {
    throw new UnreachableError();
  }
  if (GATEWAY_DOWN.has(res.status)) throw new UnreachableError();
  return res;
}

/** What is still queued, and how much of it the server actually turned down. */
export function queueCounts(queue: OutboxEntry[]): { pending: number; failed: number } {
  return {
    pending: queue.length,
    failed: queue.filter((e) => e.status === 'failed' && e.lastError !== UNREACHABLE).length,
  };
}
