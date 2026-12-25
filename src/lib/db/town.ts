import { neon } from "@neondatabase/serverless";
import { buildDigest, DIGEST_TICKS, type Digest } from "../sim/digest";
import type { TickResult } from "../sim/simulate";
import { normalizeMatters } from "../sim/social";
import type { Location, TownState } from "../sim/types";
import {
  tickPayload,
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
  /**
   * The last real day, summed up from every event it recorded. The state keeps
   * only the latest few. When absent, as in the demo, it is built from the state.
   */
  digest?: Digest;
}

/** One statement, so everything it returns belongs to the same tick. */
const READ_TOWN = `
  select json_build_object(
    'world', (select row_to_json(w) from public.world_state w where id = 1),
    'locations', (select json_agg(l order by l.id) from public.locations l),
    'agents', (select json_agg(a order by a.id) from public.agents a),
    'market', (select json_agg(m) from public.market_prices m),
    'events', (
      select json_agg(e order by e.tick, e.seq)
      from (select * from public.events order by tick desc, seq desc limit 240) e
    ),
    'digest_events', (
      select json_agg(e order by e.tick, e.seq)
      from (
        select id, tick, seq, day, type, location_id, agent_id, target_id, summary, data
        from public.events
        where tick > (select tick from public.world_state where id = 1) - ${DIGEST_TICKS}
      ) e
    ),
    'conversations', (
      select json_agg(c order by c.tick, c.seq)
      from (select * from public.conversations order by tick desc, seq desc limit 80) c
    ),
    'gazettes', (
      select json_agg(g order by g.day)
      from (select * from public.gazette_editions order by day desc limit 40) g
    )
  ) as town`;

type TownRows = { world: Row | null } & Record<
  "locations" | "agents" | "market" | "events" | "digest_events" | "conversations" | "gazettes",
  Row[] | null
>;

export async function loadTown(url: string): Promise<TownSnapshot> {
  const [result] = await neon(url).query(READ_TOWN);
  const { world, locations, agents, market, events, digest_events, conversations, gazettes } = result?.town as TownRows;
  if (!world) throw new Error("The database holds no town. Run `npm run db:setup` first.");

  const state: TownState = {
    seed: Number(world.seed),
    tick: Number(world.tick),
    treasury: Number(world.treasury),
    bonds: world.bonds as TownState["bonds"],
    matters: normalizeMatters(world.matters),
    agents: (agents ?? []).map(toAgent),
    market: toMarket(market ?? []),
    events: (events ?? []).map(toEvent),
    conversations: (conversations ?? []).map(toConversation),
    gazettes: (gazettes ?? []).map(toGazette),
  };

  return {
    state,
    locations: (locations ?? []).map(toLocation),
    mind: world.mind as Mind,
    updatedAt: world.updated_at as string,
    digest: buildDigest({ ...state, events: (digest_events ?? []).map(toEvent) }),
  };
}

/** Saves a tick whole, or throws if the town is no longer at `expectedTick`. */
export async function commitTick(
  url: string,
  expectedTick: number,
  result: TickResult,
  mind: Mind,
): Promise<void> {
  await neon(url).query("select public.commit_tick($1::integer, $2::jsonb)", [
    expectedTick,
    JSON.stringify(tickPayload(result, mind)),
  ]);
}
