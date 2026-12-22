import {
  agentRow,
  conversationRow,
  eventRow,
  gazetteRow,
  locationRow,
  marketRow,
  worldRow,
  type Row,
} from "../supabase/rows";
import { createInitialState } from "./seed";
import { RESOURCES } from "./types";
import { LOCATIONS } from "./world";

const TEXT_ARRAYS = new Set(["personality", "market_goods", "notices"]);

function literal(column: string, value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value === "string") return `'${value.replaceAll("'", "''")}'`;
  if (Array.isArray(value) && TEXT_ARRAYS.has(column)) {
    return value.length === 0
      ? "'{}'::text[]"
      : `array[${value.map((item) => literal("", item)).join(", ")}]::text[]`;
  }
  return `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
}

function insert(table: string, rows: Row[]): string {
  const columns = Object.keys(rows[0]!);
  const values = rows.map((row) => `  (${columns.map((column) => literal(column, row[column])).join(", ")})`);
  return `insert into public.${table}\n  (${columns.join(", ")})\nvalues\n${values.join(",\n")}\non conflict do nothing;\n`;
}

/** Writes the opening state as SQL, so the database and the demo begin from the same town. */
export function buildSeedSql(): string {
  const state = createInitialState();
  return [
    "-- The opening state of Bramstead.",
    "-- Generated from src/lib/sim/seed.ts by `npm run db:seed:generate`. Do not edit by hand.",
    "-- Running it twice is harmless: rows that already exist are left alone.",
    "",
    "begin;",
    "",
    insert("locations", LOCATIONS.map(locationRow)),
    insert("agents", state.agents.map(agentRow)),
    insert("market_prices", RESOURCES.map((resource) => marketRow(state.market[resource]))),
    insert("events", state.events.map(eventRow)),
    insert("conversations", state.conversations.map(conversationRow)),
    insert("gazette_editions", state.gazettes.map(gazetteRow)),
    insert("world_state", [worldRow(state, "mock")]),
    "commit;",
    "",
  ].join("\n");
}
