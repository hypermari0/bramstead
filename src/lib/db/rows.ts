import { dateLabel, dayOfTick, phaseOfTick } from "../sim/calendar";
import type { TickResult } from "../sim/simulate";
import { normalizeIntention, normalizeMemories } from "../sim/social";
import {
  RESOURCES,
  type Agent,
  type Conversation,
  type GazetteEdition,
  type Location,
  type Market,
  type MarketPrice,
  type TownEvent,
  type TownState,
} from "../sim/types";

/** Which kind of mind made the decisions of the latest tick. */
export type Mind = "mock" | "llm" | "mixed";

// Database rows use snake_case. These functions are the only place that knows it.

export type Row = Record<string, unknown>;

export function worldRow(state: TownState, mind: Mind): Row {
  return {
    id: 1,
    seed: state.seed,
    tick: state.tick,
    day: dayOfTick(state.tick),
    phase: phaseOfTick(state.tick),
    date_label: dateLabel(dayOfTick(state.tick)),
    treasury: state.treasury,
    bonds: state.bonds,
    matters: state.matters ?? [],
    mind,
  };
}

export function locationRow(location: Location): Row {
  return {
    id: location.id,
    name: location.name,
    short_name: location.shortName,
    trade: location.trade,
    description: location.description,
    produces: location.produces,
    market_goods: location.marketGoods,
    map_x: location.mapX,
    map_y: location.mapY,
    links: location.links,
  };
}

export function agentRow(agent: Agent): Row {
  return {
    id: agent.id,
    name: agent.name,
    profession: agent.profession,
    bio: agent.bio,
    personality: agent.personality,
    traits: agent.traits,
    skills: agent.skills,
    location_id: agent.locationId,
    status: agent.status,
    pounds: agent.pounds,
    debt: agent.debt,
    credit_limit: agent.creditLimit,
    energy: agent.energy,
    inventory: agent.inventory,
    relationships: agent.relationships,
    thoughts: agent.thoughts,
    recent_actions: agent.recentActions,
    discharge_tick: agent.dischargeTick,
    bankruptcies: agent.bankruptcies,
    memories: agent.memories ?? [],
    intention: agent.intention ?? null,
  };
}

export function marketRow(entry: MarketPrice): Row {
  return {
    resource: entry.resource,
    price: entry.price,
    previous_price: entry.previousPrice,
    day_open_price: entry.dayOpenPrice,
    base_price: entry.basePrice,
    stock: entry.stock,
    target_stock: entry.targetStock,
    history: entry.history,
    last_swing_day: entry.lastSwingDay,
  };
}

export function eventRow(event: TownEvent): Row {
  return {
    id: event.id,
    tick: event.tick,
    seq: event.seq,
    day: event.day,
    type: event.type,
    location_id: event.locationId,
    agent_id: event.agentId,
    target_id: event.targetId,
    summary: event.summary,
    data: event.data,
  };
}

export function conversationRow(conversation: Conversation, seq: number): Row {
  return {
    id: conversation.id,
    tick: conversation.tick,
    seq,
    day: conversation.day,
    location_id: conversation.locationId,
    speaker_id: conversation.speakerId,
    listener_id: conversation.listenerId,
    about_id: conversation.aboutId,
    tone: conversation.tone,
    message: conversation.message,
  };
}

export function gazetteRow(edition: GazetteEdition): Row {
  return {
    day: edition.day,
    tick: edition.tick,
    date_label: edition.dateLabel,
    headline: edition.headline,
    lead: edition.lead,
    articles: edition.articles,
    prices: edition.prices,
    notices: edition.notices,
  };
}

/** Everything one tick changes, in the shape expected by the commit_tick function. */
export function tickPayload(result: TickResult, mind: Mind): Row {
  return {
    world: worldRow(result.state, mind),
    agents: result.state.agents.map(agentRow),
    market: RESOURCES.map((resource) => marketRow(result.state.market[resource])),
    events: result.events.map(eventRow),
    conversations: result.conversations.map(conversationRow),
    gazette: result.gazette ? gazetteRow(result.gazette) : null,
  };
}

// Reading. Rows come from our own tables, whose constraints guarantee these shapes.

export function toLocation(row: Row): Location {
  return {
    id: row.id as Location["id"],
    name: row.name as string,
    shortName: row.short_name as string,
    trade: row.trade as string,
    description: row.description as string,
    produces: row.produces as Location["produces"],
    marketGoods: row.market_goods as Location["marketGoods"],
    mapX: Number(row.map_x),
    mapY: Number(row.map_y),
    links: row.links as Location["links"],
  };
}

export function toAgent(row: Row): Agent {
  return {
    id: row.id as string,
    name: row.name as string,
    profession: row.profession as string,
    bio: row.bio as string,
    personality: row.personality as string[],
    traits: row.traits as Agent["traits"],
    skills: row.skills as Agent["skills"],
    locationId: row.location_id as Agent["locationId"],
    status: row.status as Agent["status"],
    pounds: Number(row.pounds),
    debt: Number(row.debt),
    creditLimit: Number(row.credit_limit),
    energy: Number(row.energy),
    inventory: row.inventory as Agent["inventory"],
    relationships: row.relationships as Agent["relationships"],
    thoughts: row.thoughts as Agent["thoughts"],
    recentActions: row.recent_actions as Agent["recentActions"],
    dischargeTick: row.discharge_tick === null ? null : Number(row.discharge_tick),
    bankruptcies: Number(row.bankruptcies),
    // Rows saved before social memory existed have neither column.
    memories: normalizeMemories(row.memories),
    intention: normalizeIntention(row.intention),
  };
}

export function toMarket(rows: Row[]): Market {
  const market = {} as Market;
  for (const resource of RESOURCES) {
    const row = rows.find((candidate) => candidate.resource === resource);
    if (!row) throw new Error(`market_prices has no row for ${resource}`);
    market[resource] = {
      resource,
      price: Number(row.price),
      previousPrice: Number(row.previous_price),
      dayOpenPrice: Number(row.day_open_price),
      basePrice: Number(row.base_price),
      stock: Number(row.stock),
      targetStock: Number(row.target_stock),
      history: (row.history as unknown[]).map(Number),
      lastSwingDay: Number(row.last_swing_day),
    };
  }
  return market;
}

export function toEvent(row: Row): TownEvent {
  return {
    id: row.id as string,
    tick: Number(row.tick),
    seq: Number(row.seq),
    day: Number(row.day),
    type: row.type as TownEvent["type"],
    locationId: row.location_id as TownEvent["locationId"],
    agentId: row.agent_id as string | null,
    targetId: row.target_id as string | null,
    summary: row.summary as string,
    data: row.data as TownEvent["data"],
  };
}

export function toConversation(row: Row): Conversation {
  return {
    id: row.id as string,
    tick: Number(row.tick),
    day: Number(row.day),
    locationId: row.location_id as Conversation["locationId"],
    speakerId: row.speaker_id as string,
    listenerId: row.listener_id as string,
    aboutId: row.about_id as string | null,
    tone: row.tone as Conversation["tone"],
    message: row.message as string,
  };
}

export function toGazette(row: Row): GazetteEdition {
  return {
    day: Number(row.day),
    tick: Number(row.tick),
    dateLabel: row.date_label as string,
    headline: row.headline as string,
    lead: row.lead as string,
    articles: row.articles as GazetteEdition["articles"],
    prices: row.prices as GazetteEdition["prices"],
    notices: row.notices as string[],
  };
}
