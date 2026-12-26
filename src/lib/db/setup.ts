import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Pool } from "@neondatabase/serverless";
import { SOCIAL_MIGRATION } from "./migrate";
import { VISITS_MIGRATION } from "./visits";

/** Creates the schema if it is missing, then adds the opening town. Safe to run again. */
export async function setUpDatabase(url: string): Promise<string[]> {
  const steps: string[] = [];
  const pool = new Pool({ connectionString: url, max: 1 });
  const client = await pool.connect();
  try {
    const { rows } = await client.query("select to_regclass('public.world_state') is not null as ready");
    if (rows[0]?.ready) {
      steps.push("Schema already in place.");
    } else {
      const migration = await readFile(resolve("db/migrations/001_bramstead_schema.sql"), "utf8");
      await client.query(`begin;\n${migration}\ncommit;`);
      steps.push("Created the schema.");
    }
    // Later changes are idempotent, so they run every time, before the seed that uses them.
    await client.query("begin");
    try {
      for (const statement of [...SOCIAL_MIGRATION, ...VISITS_MIGRATION]) await client.query(statement);
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
    steps.push("Applied 002_social_memory (social memory, intentions and open matters).");
    steps.push("Applied 003_visit_counter (the visit counter behind /stats).");
    await client.query(await readFile(resolve("db/seed.sql"), "utf8"));
    const { rows: world } = await client.query("select tick from public.world_state where id = 1");
    steps.push(`The town is ready at tick ${world[0]?.tick}.`);
    return steps;
  } finally {
    client.release();
    await pool.end();
  }
}
