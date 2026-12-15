// Web platform driver resolver. STATIC imports of the OPFS probe + wasm-SQLite driver;
// expo-sqlite is never referenced here, so it stays out of the web bundle. Returns null when
// OPFS is unavailable, so the caller falls back to the in-memory runtime.
import { opfsAvailable } from '../opfs/opfs';
import { openWebSqlDriver } from '../sql/webSqlDriver';
import type { SqlDriver } from '../sql/driver';

export interface PickedDriver {
  driver: SqlDriver;
  label: string;
}

export async function openPlatformDriver(name: string): Promise<PickedDriver | null> {
  if (!opfsAvailable()) return null;
  return { driver: await openWebSqlDriver(`${name}.sqlite`), label: 'browser (OPFS SQLite)' };
}
