import type { SupabaseClient } from "@supabase/supabase-js";
import type { Location, TownState } from "../sim/types";
import {
  toAgent,
  toConversation,
  toEvent,
  toGazette,
  toLocation,
  toMarket,
  type Mind,
  type Row,
} from "./rows";

export interface TownSnapshot {
  state: TownState;
  locations: Location[];
  mind: Mind;
  /** When the latest tick was recorded, or null in the local demo. */
  updatedAt: string | null;
}

async function rows(
  query: PromiseLike<{ data: unknown; error: { message: string } | null }>,
  table: string,
): Promise<Row[]> {
  const { data, error } = await query;
  if (error) throw new Error(`Could not read ${table}: ${error.message}`);
  return (data ?? []) as Row[];
}

/**
 * Reads the current town. The tables are fetched separately, so the tick is
 * checked again at the end and the read is repeated if a new tick landed in
 * between.
 */
export async function loadTown(client: SupabaseClient): Promise<TownSnapshot> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const [world] = await rows(client.from("world_state").select("*").eq("id", 1), "world_state");
    if (!world) {
      throw new Error("world_state is empty. Run supabase/seed.sql against this project first.");
    }

    const [locations, agents, market, events, conversations, gazettes] = await Promise.all([
      rows(client.from("locations").select("*"), "locations"),
      rows(client.from("agents").select("*").order("id"), "agents"),
      rows(client.from("market_prices").select("*"), "market_prices"),
      rows(
        client.from("events").select("*").order("tick", { ascending: false }).order("seq", { ascending: false }).limit(240),
        "events",
      ),
      rows(
        client.from("conversations").select("*").order("tick", { ascending: false }).order("seq", { ascending: false }).limit(80),
        "conversations",
      ),
      rows(client.from("gazette_editions").select("*").order("day", { ascending: false }).limit(40), "gazette_editions"),
    ]);

    const [after] = await rows(client.from("world_state").select("tick").eq("id", 1), "world_state");
    if (after?.tick !== world.tick) continue;

    return {
      state: {
        seed: Number(world.seed),
        tick: Number(world.tick),
        treasury: Number(world.treasury),
        bonds: world.bonds as TownState["bonds"],
        agents: agents.map(toAgent),
        market: toMarket(market),
        events: events.map(toEvent).reverse(),
        conversations: conversations.map(toConversation).reverse(),
        gazettes: gazettes.map(toGazette).reverse(),
      },
      locations: locations.map(toLocation),
      mind: world.mind as Mind,
      updatedAt: world.updated_at as string,
    };
  }
  throw new Error("The town kept changing while it was being read. Try again.");
}
