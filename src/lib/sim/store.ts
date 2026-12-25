import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Mind } from "../db/rows";
import { ensureSchema } from "../db/migrate";
import { commitTick, loadTown } from "../db/town";
import { createInitialState } from "./seed";
import { normalizeSocial } from "./social";
import type { TickResult } from "./simulate";
import type { TownState } from "./types";

export interface Store {
  readonly name: string;
  load(): Promise<TownState>;
  /** Saves a tick, or throws if another worker has moved the town on since it was loaded. */
  commit(previousTick: number, result: TickResult, mind: Mind): Promise<void>;
}

export class DatabaseStore implements Store {
  readonly name = "database";

  constructor(private readonly url: string) {}

  async load(): Promise<TownState> {
    // The worker is the only writer, so it brings the schema up to date before
    // its first read. The statements are idempotent and skipped once applied.
    await ensureSchema(this.url);
    return (await loadTown(this.url)).state;
  }

  async commit(previousTick: number, result: TickResult, mind: Mind): Promise<void> {
    await commitTick(this.url, previousTick, result, mind);
  }
}

/** Keeps the town in a local file, for running the worker before a database is set up. */
export class FileStore implements Store {
  readonly name: string;

  constructor(private readonly path: string) {
    this.name = `local file ${path}`;
  }

  async load(): Promise<TownState> {
    try {
      return normalizeSocial(JSON.parse(await readFile(this.path, "utf8")) as TownState);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return createInitialState();
      throw error;
    }
  }

  async commit(_previousTick: number, result: TickResult): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true });
    const draft = `${this.path}.tmp`;
    await writeFile(draft, JSON.stringify(result.state));
    await rename(draft, this.path);
  }
}

export function databaseStoreFromEnv(env: Record<string, string | undefined>): DatabaseStore | null {
  return env.DATABASE_URL ? new DatabaseStore(env.DATABASE_URL) : null;
}
