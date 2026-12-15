// Open the app's ONE local database (repo + outbox + media queue share it), picking the
// durable runtime for the platform: native device SQLite (expo-sqlite), wasm-SQLite over
// OPFS on web, or an in-memory fallback where OPFS is unavailable. Screens never see it —
// they get a Repository. The raw driver is exposed so the media queue can persist too.
import { InMemoryRepository } from '../memory';
import { SqlRepository } from '../sql/sqlRepository';
import { InMemoryOutbox } from '../outbox/memoryOutbox';
import { SqlOutbox } from '../outbox/sqlOutbox';
import type { Repository } from '../contract';
import type { Outbox } from '../outbox/contract';
import type { SqlDriver } from '../sql/driver';
import { SqlMediaQueue } from '../media/sqlMediaQueue';
import { InMemoryMediaQueue } from '../media/memoryMediaQueue';
import type { MediaQueue } from '../media/contract';
import { openPlatformDriver } from './driverResolver';

export interface OpenedDatabase {
  repo: Repository;
  outbox: Outbox;
  media: MediaQueue;
  /** Human label of the chosen runtime (shown in dev/diagnostics). */
  label: string;
}

async function fromDriver(driver: SqlDriver, label: string): Promise<OpenedDatabase> {
  return {
    repo: await SqlRepository.create(driver),
    outbox: await SqlOutbox.create(driver),
    media: await SqlMediaQueue.create(driver),
    label,
  };
}

export async function openDatabase(name = 'bygsmart-app'): Promise<OpenedDatabase> {
  // Platform-split static import (driverResolver / .web) — no dynamic chunk (fixes the
  // Hermes async-chunk parse error on device). Returns null ⇒ in-memory fallback.
  const picked = await openPlatformDriver(name);
  if (picked) return fromDriver(picked.driver, picked.label);
  return { repo: new InMemoryRepository(), outbox: new InMemoryOutbox(), media: new InMemoryMediaQueue(), label: 'hukommelse (web)' };
}
