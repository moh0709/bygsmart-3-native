// Native platform driver resolver. STATIC import of the expo-sqlite driver so Metro inlines
// it into the main bundle instead of emitting a separate async chunk (that async chunk used
// to fail Hermes parse on device — a dev-server code-splitting artifact). The `.web.ts`
// sibling resolves the web driver, so expo-sqlite never enters the web graph.
import { openExpoSqliteDriver } from '../sql/expoSqliteDriver';
import type { SqlDriver } from '../sql/driver';

export interface PickedDriver {
  driver: SqlDriver;
  label: string;
}

/** Native: device SQLite via expo-sqlite. */
export async function openPlatformDriver(name: string): Promise<PickedDriver | null> {
  return { driver: await openExpoSqliteDriver(`${name}.db`), label: 'enhed (SQLite)' };
}
