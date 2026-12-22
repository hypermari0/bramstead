import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { tickPayload, type Mind } from "../supabase/rows";
import { loadTown } from "../supabase/town";
import { createInitialState } from "./seed";
import type { TickResult } from "./simulate";
import type { TownState } from "./types";

export interface Store {
  readonly name: string;
  load(): Promise<TownState>;
  /** Saves a tick, or throws if another worker has moved the town on since it was loaded. */
  commit(previousTick: number, result: TickResult, mind: Mind): Promise<void>;
}

export class SupabaseStore implements Store {
  readonly name = "Supabase";
  private readonly client: SupabaseClient;

  constructor(url: string, serviceRoleKey: string) {
    this.client = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async load(): Promise<TownState> {
    return (await loadTown(this.client)).state;
  }

  async commit(previousTick: number, result: TickResult, mind: Mind): Promise<void> {
    const { error } = await this.client.rpc("commit_tick", {
      expected_tick: previousTick,
      payload: tickPayload(result, mind),
    });
    if (error) throw new Error(`Could not save tick ${result.state.tick}: ${error.message}`);
  }
}

/** Keeps the town in a local file, for running the worker before Supabase is set up. */
export class FileStore implements Store {
  readonly name: string;

  constructor(private readonly path: string) {
    this.name = `local file ${path}`;
  }

  async load(): Promise<TownState> {
    try {
      return JSON.parse(await readFile(this.path, "utf8")) as TownState;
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

export function supabaseStoreFromEnv(env: Record<string, string | undefined>): SupabaseStore | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? new SupabaseStore(url, key) : null;
}
