/**
 * The rule book of Bramstead.
 *
 * Agents (whether driven by a language model or by the mock policy) only ever
 * propose actions. Every proposal is parsed, checked against the current
 * state, and applied here. Nothing else in the codebase changes a balance,
 * an inventory or a position.
 */
import { dayOfTick, isDayEnd, TICKS_PER_DAY } from "./calendar";
import { adjustStock, quoteBuy, quoteSell, unitPrice } from "./market";
import { formatMoney, toShilling } from "./money";
import { createRng } from "./rng";
import {
  LOCATION_IDS,
  RESOURCES,
  TONES,
  type Action,
  type Agent,
  type Conversation,
  type EventType,
  type LocationId,
  type Resource,
  type Speech,
  type Tone,
  type TownEvent,
  type TownState,
} from "./types";
import { getLocation, linkBetween, LOCATIONS, nextStep, RECIPES, RULES } from "./world";

export const RESOURCE_LABEL: Record<Resource, string> = {
  coal: "coal",
  iron: "iron",
  cotton: "cotton",
  beer: "beer",
};

const UNIT: Record<Resource, [one: string, many: string]> = {
  coal: ["ton of coal", "tons of coal"],
  iron: ["bar of iron", "bars of iron"],
  cotton: ["bolt of cotton", "bolts of cotton"],
  beer: ["barrel of beer", "barrels of beer"],
};

export function describeGoods(resource: Resource, quantity: number): string {
  return `${quantity} ${UNIT[resource][quantity === 1 ? 0 : 1]}`;
}

export type Result<T> = { ok: true; value: T } | { ok: false; reason: string };

const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

/** Collects what happens during one tick and numbers it in order. */
export class TickLog {
  readonly events: TownEvent[] = [];
  readonly conversations: Conversation[] = [];
  /** Who has already worked at each site this tick. */
  readonly workers = new Map<LocationId, string[]>();

  constructor(readonly tick: number) {}

  add(
    type: EventType,
    summary: string,
    details: Partial<Pick<TownEvent, "locationId" | "agentId" | "targetId" | "data">> = {},
  ): void {
    const seq = this.events.length;
    this.events.push({
      id: `${this.tick}-${seq}`,
      tick: this.tick,
      seq,
      day: dayOfTick(this.tick),
      type,
      locationId: details.locationId ?? null,
      agentId: details.agentId ?? null,
      targetId: details.targetId ?? null,
      summary,
      data: details.data ?? {},
    });
  }
}

export function findAgent(state: TownState, id: string): Agent | undefined {
  return state.agents.find((agent) => agent.id === id);
}

export function carried(agent: Agent): number {
  return RESOURCES.reduce((sum, resource) => sum + agent.inventory[resource], 0);
}

/** Money plus goods at listed prices, less debt. */
export function netWorth(agent: Agent, state: Pick<TownState, "market">): number {
  const goods = RESOURCES.reduce(
    (sum, resource) => sum + agent.inventory[resource] * state.market[resource].price,
    0,
  );
  return toShilling(agent.pounds + goods - agent.debt);
}

export function totalDebt(state: Pick<TownState, "agents">): number {
  return toShilling(state.agents.reduce((sum, agent) => sum + agent.debt, 0));
}

// ---------------------------------------------------------------------------
// Parsing: turns untrusted input into a well-formed action
// ---------------------------------------------------------------------------

function cleanText(value: unknown, limit: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

export function cleanThought(value: unknown): string {
  return cleanText(value, RULES.thoughtLength);
}

function asQuantity(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

function asMoney(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const amount = toShilling(value);
  return amount > 0 && amount < 1_000_000 ? amount : null;
}

function oneOf<T extends string>(options: readonly T[], value: unknown): T | null {
  return options.find((option) => option === value) ?? null;
}

export function parseAction(raw: unknown): Result<Action> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return fail("the intention could not be understood");
  }
  const input = raw as Record<string, unknown>;

  switch (input.type) {
    case "rest":
    case "produce":
      return { ok: true, value: { type: input.type } };

    case "move": {
      const to = oneOf(LOCATION_IDS, input.to);
      return to ? { ok: true, value: { type: "move", to } } : fail("there is no such place in Bramstead");
    }

    case "buy":
    case "sell": {
      const resource = oneOf(RESOURCES, input.resource);
      const quantity = asQuantity(input.quantity);
      if (!resource) return fail("there is no trade in such goods");
      if (!quantity) return fail("the quantity must be a whole number above nought");
      return { ok: true, value: { type: input.type, resource, quantity } };
    }

    case "negotiate": {
      const resource = oneOf(RESOURCES, input.resource);
      const side = oneOf(["buy", "sell"] as const, input.side);
      const quantity = asQuantity(input.quantity);
      const price = asMoney(input.unitPrice);
      if (typeof input.withAgentId !== "string") return fail("no one was named to bargain with");
      if (!resource) return fail("there is no trade in such goods");
      if (!side || !quantity || !price) return fail("the terms offered were incomplete");
      return {
        ok: true,
        value: {
          type: "negotiate",
          withAgentId: input.withAgentId,
          side,
          resource,
          quantity,
          unitPrice: price,
        },
      };
    }

    case "borrow":
    case "repay": {
      const amount = asMoney(input.amount);
      return amount
        ? { ok: true, value: { type: input.type, amount } }
        : fail("the sum named was not a proper one");
    }

    case "converse": {
      const message = cleanText(input.message, RULES.messageLength);
      const tone = oneOf(TONES, input.tone) ?? "neutral";
      if (typeof input.withAgentId !== "string") return fail("no one was named to speak with");
      if (!message) return fail("nothing was said");
      const about = typeof input.aboutAgentId === "string" ? input.aboutAgentId : undefined;
      return {
        ok: true,
        value: {
          type: "converse",
          withAgentId: input.withAgentId,
          message,
          tone,
          ...(about ? { aboutAgentId: about } : {}),
        },
      };
    }

    default:
      return fail("the intention could not be understood");
  }
}

/** Parses the optional remark a decision may carry alongside its action. */
export function parseSpeech(raw: unknown): Result<Speech> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return fail("no remark was made");
  const input = raw as Record<string, unknown>;
  const message = cleanText(input.message, RULES.messageLength);
  if (typeof input.withAgentId !== "string") return fail("no one was named to speak with");
  if (!message) return fail("nothing was said");
  return {
    ok: true,
    value: {
      withAgentId: input.withAgentId,
      message,
      tone: oneOf(TONES, input.tone) ?? "neutral",
      aboutAgentId: typeof input.aboutAgentId === "string" && input.aboutAgentId ? input.aboutAgentId : null,
    },
  };
}

// ---------------------------------------------------------------------------
// Validation: checks a well-formed action against the state of the town
// ---------------------------------------------------------------------------

/** Returns the reason an action is not allowed, or null when it is. */
export function validateAction(state: TownState, agent: Agent, action: Action): string | null {
  if (agent.status === "bankrupt" && !["move", "converse", "rest"].includes(action.type)) {
    return "a bankrupt may not trade until discharged";
  }

  switch (action.type) {
    case "rest":
      return null;

    case "move": {
      if (action.to === agent.locationId) return "they were already there";
      // A place further off is travelled one leg per tick, along the shortest route.
      const step = nextStep(agent.locationId, action.to);
      const link = step && linkBetween(agent.locationId, step);
      if (!link) return `no canal or road leads to ${getLocation(action.to).name}`;
      const energy = link === "canal" ? RULES.canalEnergy : RULES.roadEnergy;
      if (agent.energy < energy) return "they were too weary to travel";
      return null;
    }

    case "produce": {
      const recipe = Object.values(RECIPES).find((r) => r.locationId === agent.locationId);
      if (!recipe) return "nothing is made at this place";
      if (agent.energy < recipe.energy) return "they were too weary to work";
      for (const resource of RESOURCES) {
        const needed = recipe.inputs[resource] ?? 0;
        if (agent.inventory[resource] < needed) return `the work needs ${describeGoods(resource, needed)}`;
      }
      const used = RESOURCES.reduce((sum, r) => sum + (recipe.inputs[r] ?? 0), 0);
      if (carried(agent) - used + outputOf(agent, recipe.output) > RULES.carryLimit) {
        return "their stores were already full";
      }
      return null;
    }

    case "buy": {
      if (!getLocation(agent.locationId).marketGoods.includes(action.resource)) {
        return `no ${action.resource} is sold at this place`;
      }
      if (agent.energy < RULES.tradeEnergy) return "they were too weary to trade";
      if (action.quantity > RULES.maxTradeQuantity) return "the order was larger than the clerk will take";
      if (state.market[action.resource].stock < action.quantity) {
        return `the town had only ${describeGoods(action.resource, state.market[action.resource].stock)} left`;
      }
      if (carried(agent) + action.quantity > RULES.carryLimit) return "their stores could not hold so much";
      const cost = quoteBuy(state.market, action.resource, action.quantity, agent.locationId);
      if (cost > agent.pounds) return `it would have cost ${formatMoney(cost)}`;
      return null;
    }

    case "sell": {
      if (!getLocation(agent.locationId).marketGoods.includes(action.resource)) {
        return `no one buys ${action.resource} at this place`;
      }
      if (agent.energy < RULES.tradeEnergy) return "they were too weary to trade";
      if (action.quantity > RULES.maxTradeQuantity) return "the lot was larger than the clerk will take";
      if (agent.inventory[action.resource] < action.quantity) return "they had not the goods to sell";
      const proceeds = quoteSell(state.market, action.resource, action.quantity, agent.locationId);
      if (proceeds > state.treasury) return "the town treasury could not pay";
      return null;
    }

    case "negotiate": {
      const other = findAgent(state, action.withAgentId);
      if (!other || other.id === agent.id) return "there was no such person to bargain with";
      if (other.locationId !== agent.locationId) return `${other.name} was not there`;
      if (other.status === "bankrupt") return `${other.name} is bankrupt and may not trade`;
      if (agent.energy < RULES.tradeEnergy) return "they were too weary to bargain";
      const [buyer, seller] = action.side === "buy" ? [agent, other] : [other, agent];
      if (seller.inventory[action.resource] < action.quantity) {
        return `${seller.name} had not so much ${action.resource} to part with`;
      }
      if (toShilling(action.unitPrice * action.quantity) > buyer.pounds) {
        return `${buyer.name} had not the money`;
      }
      if (carried(buyer) + action.quantity > RULES.carryLimit) {
        return `${buyer.name} had no room for the goods`;
      }
      return null;
    }

    case "borrow": {
      if (agent.locationId !== "exchange") return "loans are made only at the Exchange";
      if (action.amount < RULES.minLoan) return "the bank does not trouble with so small a sum";
      if (agent.debt + action.amount > agent.creditLimit) {
        return `the bank will trust them with no more than ${formatMoney(agent.creditLimit)} in all`;
      }
      if (action.amount > state.treasury) return "the bank had not the coin to lend";
      return null;
    }

    case "repay": {
      if (agent.locationId !== "exchange") return "debts are settled only at the Exchange";
      if (agent.debt <= 0) return "they owed nothing";
      if (action.amount > agent.debt) return `they owed only ${formatMoney(agent.debt)}`;
      if (action.amount > agent.pounds) return "they had not the money";
      return null;
    }

    case "converse": {
      const refusal = validateSpeech(state, agent, action.withAgentId, action.aboutAgentId);
      if (refusal) return refusal;
      if (agent.energy < RULES.talkEnergy) return "they were too weary to talk";
      return null;
    }
  }
}

/**
 * Checks that `agent` can address `withAgentId`, optionally about a third
 * person. Shared by the converse action and by speech made alongside an
 * action. The listener must be at the agent's current location.
 */
function validateSpeech(
  state: TownState,
  agent: Agent,
  withAgentId: string,
  aboutAgentId: string | null | undefined,
): string | null {
  const other = findAgent(state, withAgentId);
  if (!other || other.id === agent.id) return "there was no one of that name to speak with";
  if (other.locationId !== agent.locationId) return `${other.name} was not there`;
  if (aboutAgentId !== undefined && aboutAgentId !== null) {
    const about = findAgent(state, aboutAgentId);
    if (!about || about.id === agent.id || about.id === other.id) return "the person spoken of was not known";
  }
  return null;
}

export function skillAt(agent: Agent, resource: Resource): number {
  return agent.skills[resource] ?? RULES.unskilled;
}

export function outputOf(agent: Agent, resource: Resource): number {
  return Math.max(1, Math.round(RECIPES[resource].yield * skillAt(agent, resource)));
}

/**
 * The worst unit price a person will take in a private bargain. Friends give
 * better terms, and people pay over the odds for what their own trade needs.
 */
export function reservationPrice(
  state: TownState,
  agent: Agent,
  counterpartId: string,
  role: "buyer" | "seller",
  resource: Resource,
): number {
  const listed = state.market[resource].price;
  const regard = (agent.relationships[counterpartId] ?? 0) / 100;
  const needed = Object.values(RECIPES).some(
    (recipe) => (agent.skills[recipe.output] ?? 0) >= 1 && (recipe.inputs[resource] ?? 0) > 0,
  );
  const factor =
    role === "buyer"
      ? 0.95 + 0.12 * regard + (needed ? 0.1 : -0.05)
      : 1 - 0.12 * regard + (needed ? 0.15 : -0.05);
  return toShilling(listed * factor);
}

function changeRegard(from: Agent, to: Agent, amount: number): void {
  const now = from.relationships[to.id] ?? 0;
  // Regard is slower to grow the warmer it already is, and the same for enmity.
  const room = Math.sign(amount) === Math.sign(now) ? 1 - Math.abs(now) / 125 : 1;
  const next = Math.round(now + amount * room);
  from.relationships[to.id] = Math.max(-100, Math.min(100, next));
}

// ---------------------------------------------------------------------------
// Application: the only place where an action changes the town
// ---------------------------------------------------------------------------

/**
 * Parses, validates and applies one proposed action to `state` in place.
 * A refused action is entered in the log and otherwise has no effect.
 */
export function applyAction(
  state: TownState,
  agentId: string,
  raw: unknown,
  log: TickLog,
): Result<Action> {
  const agent = findAgent(state, agentId);
  if (!agent) return fail(`Unknown agent: ${agentId}`);

  const parsed = parseAction(raw);
  const reason = parsed.ok ? validateAction(state, agent, parsed.value) : parsed.reason;
  if (!parsed.ok || reason !== null) {
    const why = reason ?? "the intention could not be understood";
    log.add("refused", `${agent.name} was thwarted: ${why}.`, {
      agentId,
      locationId: agent.locationId,
      data: { action: parsed.ok ? parsed.value.type : "unknown", reason: why },
    });
    return fail(why);
  }

  perform(state, agent, parsed.value, log);
  return parsed;
}

function perform(state: TownState, agent: Agent, action: Action, log: TickLog): void {
  const here = getLocation(agent.locationId);
  const at = { agentId: agent.id, locationId: agent.locationId };

  switch (action.type) {
    case "rest": {
      agent.energy = Math.min(100, agent.energy + RULES.restEnergy);
      log.add("rest", `${agent.name} rested at ${here.name}.`, at);
      return;
    }

    case "move": {
      const step = nextStep(agent.locationId, action.to)!;
      const link = linkBetween(agent.locationId, step)!;
      agent.energy -= link === "canal" ? RULES.canalEnergy : RULES.roadEnergy;
      if (link === "canal") {
        // Those who cannot pay the lock-keeper walk the towpath for nothing.
        const toll = Math.min(agent.pounds, RULES.canalToll);
        agent.pounds = toShilling(agent.pounds - toll);
        state.treasury = toShilling(state.treasury + toll);
      }
      agent.locationId = step;
      const manner = link === "canal" ? "took the canal" : "went by road";
      // The destination is kept in the entry, and so in the agent's recent actions,
      // so that the next turn can see where the journey is bound.
      const onward = step === action.to ? "" : `, bound for ${getLocation(action.to).name}`;
      log.add("move", `${agent.name} ${manner} from ${here.name} to ${getLocation(step).name}${onward}.`, {
        agentId: agent.id,
        locationId: step,
        data: { from: here.id, to: step, destination: action.to, link },
      });
      return;
    }

    case "produce": {
      const recipe = Object.values(RECIPES).find((r) => r.locationId === agent.locationId)!;
      for (const resource of RESOURCES) agent.inventory[resource] -= recipe.inputs[resource] ?? 0;
      const made = outputOf(agent, recipe.output);
      agent.inventory[recipe.output] += made;
      agent.energy -= recipe.energy;

      const verb = { coal: "raised", iron: "cast", cotton: "wove", beer: "brewed" }[recipe.output];
      log.add("produce", `${agent.name} ${verb} ${describeGoods(recipe.output, made)}.`, {
        ...at,
        data: { resource: recipe.output, quantity: made },
      });

      // Two people working the same site in the same hours are competitors.
      const others = log.workers.get(agent.locationId) ?? [];
      for (const id of others) {
        const other = findAgent(state, id);
        if (!other) continue;
        changeRegard(agent, other, -4);
        changeRegard(other, agent, -4);
      }
      log.workers.set(agent.locationId, [...others, agent.id]);
      return;
    }

    case "buy": {
      const cost = quoteBuy(state.market, action.resource, action.quantity, agent.locationId);
      agent.pounds = toShilling(agent.pounds - cost);
      state.treasury = toShilling(state.treasury + cost);
      agent.inventory[action.resource] += action.quantity;
      agent.energy -= RULES.tradeEnergy;
      adjustStock(state.market, action.resource, -action.quantity);
      log.add(
        "trade",
        `${agent.name} bought ${describeGoods(action.resource, action.quantity)} for ${formatMoney(cost)}.`,
        { ...at, data: { side: "buy", resource: action.resource, quantity: action.quantity, total: cost } },
      );
      return;
    }

    case "sell": {
      const proceeds = quoteSell(state.market, action.resource, action.quantity, agent.locationId);
      agent.pounds = toShilling(agent.pounds + proceeds);
      state.treasury = toShilling(state.treasury - proceeds);
      agent.inventory[action.resource] -= action.quantity;
      agent.energy -= RULES.tradeEnergy;
      adjustStock(state.market, action.resource, action.quantity);
      log.add(
        "trade",
        `${agent.name} sold ${describeGoods(action.resource, action.quantity)} for ${formatMoney(proceeds)}.`,
        { ...at, data: { side: "sell", resource: action.resource, quantity: action.quantity, total: proceeds } },
      );
      return;
    }

    case "negotiate": {
      const other = findAgent(state, action.withAgentId)!;
      const [buyer, seller] = action.side === "buy" ? [agent, other] : [other, agent];
      const goods = describeGoods(action.resource, action.quantity);
      const total = toShilling(action.unitPrice * action.quantity);
      const limit = reservationPrice(
        state,
        other,
        agent.id,
        action.side === "buy" ? "seller" : "buyer",
        action.resource,
      );
      const accepted = action.side === "buy" ? action.unitPrice >= limit : action.unitPrice <= limit;
      agent.energy -= RULES.tradeEnergy;
      const data = {
        accepted,
        side: action.side,
        resource: action.resource,
        quantity: action.quantity,
        total,
      };

      if (!accepted) {
        const listed = state.market[action.resource].price;
        const insulting = Math.abs(action.unitPrice - listed) > listed * 0.4;
        changeRegard(other, agent, insulting ? -8 : -2);
        const terms =
          action.side === "buy" ? `offer of ${formatMoney(total)} for` : `price of ${formatMoney(total)} for`;
        log.add("deal", `${other.name} refused ${agent.name}’s ${terms} ${goods}.`, {
          ...at,
          targetId: other.id,
          data,
        });
        return;
      }

      buyer.pounds = toShilling(buyer.pounds - total);
      seller.pounds = toShilling(seller.pounds + total);
      seller.inventory[action.resource] -= action.quantity;
      buyer.inventory[action.resource] += action.quantity;
      changeRegard(agent, other, 7);
      changeRegard(other, agent, 7);
      log.add(
        "deal",
        `${seller.name} and ${buyer.name} shook hands on ${goods} for ${formatMoney(total)}.`,
        { ...at, targetId: other.id, data },
      );
      return;
    }

    case "borrow": {
      agent.pounds = toShilling(agent.pounds + action.amount);
      agent.debt = toShilling(agent.debt + action.amount);
      state.treasury = toShilling(state.treasury - action.amount);
      log.add("loan", `${agent.name} borrowed ${formatMoney(action.amount)} from the bank.`, {
        ...at,
        data: { amount: action.amount, debt: agent.debt },
      });
      return;
    }

    case "repay": {
      agent.pounds = toShilling(agent.pounds - action.amount);
      agent.debt = toShilling(agent.debt - action.amount);
      state.treasury = toShilling(state.treasury + action.amount);
      const rest = agent.debt > 0 ? `and still owes ${formatMoney(agent.debt)}` : "and is clear of debt";
      log.add("repayment", `${agent.name} repaid ${formatMoney(action.amount)} ${rest}.`, {
        ...at,
        data: { amount: action.amount, debt: agent.debt },
      });
      return;
    }

    case "converse": {
      agent.energy -= RULES.talkEnergy;
      speak(state, agent, action, log, agent.locationId);
      return;
    }
  }
}

/**
 * Delivers a remark: records the conversation and its event, and moves regard,
 * gossip, and (through the tick's bond review) alliances and rivalries. Used by
 * the converse action and by speech made alongside another action. The caller
 * has already validated the listener and the subject, and charged any energy.
 */
function speak(
  state: TownState,
  agent: Agent,
  speech: Pick<Speech, "withAgentId" | "message" | "tone" | "aboutAgentId">,
  log: TickLog,
  locationId: LocationId,
): void {
  const other = findAgent(state, speech.withAgentId)!;
  const about = speech.aboutAgentId ? findAgent(state, speech.aboutAgentId) : undefined;
  const warmth: Record<Tone, number> = { friendly: 10, neutral: 2, hostile: -15 };

  if (about) {
    // Gossip draws two people together and moves opinion of the third.
    changeRegard(agent, other, 3);
    changeRegard(other, agent, 3);
    changeRegard(other, about, { friendly: 6, neutral: 0, hostile: -9 }[speech.tone]);
  } else {
    changeRegard(agent, other, Math.round(warmth[speech.tone] * 0.7));
    changeRegard(other, agent, warmth[speech.tone]);
  }

  log.conversations.push({
    id: `${log.tick}-c${log.conversations.length}`,
    tick: log.tick,
    day: dayOfTick(log.tick),
    locationId,
    speakerId: agent.id,
    listenerId: other.id,
    aboutId: about?.id ?? null,
    tone: speech.tone,
    message: speech.message,
  });
  const summary = about
    ? `${agent.name} spoke to ${other.name} of ${about.name}: “${speech.message}”`
    : `${agent.name} said to ${other.name}: “${speech.message}”`;
  log.add(about ? "rumour" : "talk", summary, {
    agentId: agent.id,
    locationId,
    targetId: other.id,
    data: { tone: speech.tone, aboutId: about?.id ?? null, message: speech.message },
  });
}

/**
 * Applies a whole decision: the main action, then any remark made alongside it.
 *
 * Timing: a remark is addressed to someone at the agent's *starting* location,
 * so it is checked before the action runs and logged at that place, even if
 * the action is a move. It is delivered after the action, so the action's own
 * event stays first in the log. Alongside an action, speech costs no energy.
 *
 * A remark that is malformed, names no one present, or speaks of an unknown
 * person is silently dropped and never affects the main action. It is also
 * dropped when the action is itself a "converse", so nothing is said twice.
 */
export function applyDecision(
  state: TownState,
  agentId: string,
  decision: { action: unknown; speech?: unknown },
  log: TickLog,
): { action: Result<Action>; speech: Result<Speech> | null } {
  const agent = findAgent(state, agentId);
  if (!agent) return { action: fail(`Unknown agent: ${agentId}`), speech: null };

  let remark: Speech | null = null;
  let dropped: Result<Speech> | null = null;
  if (decision.speech !== undefined && decision.speech !== null) {
    const parsed = parseSpeech(decision.speech);
    const main = parseAction(decision.action);
    const refusal = !parsed.ok
      ? parsed.reason
      : main.ok && main.value.type === "converse"
        ? "the action was itself a conversation"
        : validateSpeech(state, agent, parsed.value.withAgentId, parsed.value.aboutAgentId);
    if (parsed.ok && refusal === null) remark = parsed.value;
    else dropped = fail(refusal ?? "no remark was made");
  }
  const startedAt = agent.locationId;

  const action = applyAction(state, agentId, decision.action, log);
  if (!remark) return { action, speech: dropped };

  speak(state, agent, remark, log, startedAt);
  return { action, speech: { ok: true, value: remark } };
}

// ---------------------------------------------------------------------------
// The town itself: demand, upkeep, credit and the ties between people
// ---------------------------------------------------------------------------

interface Tiding {
  headline: string;
  text: string;
  resource: Resource;
  change: number;
  locationId: LocationId;
}

const TIDINGS: Tiding[] = [
  { headline: "Water in the lower workings", text: "Water broke into the lower workings and drowned part of the coal stock.", resource: "coal", change: -16, locationId: "colliery" },
  { headline: "Hard frost empties the coal yards", text: "A hard frost had every household burning twice its usual coal.", resource: "coal", change: -13, locationId: "colliery" },
  { headline: "Sea-coal sold off cheap at the Wharf", text: "Two boats of sea-coal came up from the river and were sold off cheap.", resource: "coal", change: 13, locationId: "wharf" },
  { headline: "Navy Board sends for iron", text: "The Navy Board sent an order for iron, to be shipped the same day.", resource: "iron", change: -10, locationId: "wharf" },
  { headline: "Furnace lining cracks, casting lost", text: "The furnace lining cracked and a whole casting was lost.", resource: "iron", change: -8, locationId: "foundry" },
  { headline: "Shropshire iron comes to the hammer", text: "A bankrupt ironmaster’s stock was sent down from Shropshire for sale.", resource: "iron", change: 8, locationId: "wharf" },
  { headline: "Manchester house buys up our cloth", text: "A Manchester house bought up cloth for the spring fairs.", resource: "cotton", change: -9, locationId: "mill" },
  { headline: "Damp gets into the cotton", text: "Damp got into the warehouse and spoiled a stack of cotton.", resource: "cotton", change: -7, locationId: "mill" },
  { headline: "Derby draper sells up", text: "A draper from Derby gave up his shop and sold his cloth to the town.", resource: "cotton", change: 7, locationId: "wharf" },
  { headline: "Navvies drink the Red Lion dry", text: "Canal navvies were paid off and drank the Red Lion nearly dry.", resource: "beer", change: -15, locationId: "tavern" },
  { headline: "Warm spell turns the beer", text: "A warm spell turned a cellar of beer sour.", resource: "beer", change: -11, locationId: "tavern" },
  { headline: "Burton ale arrives by the boatload", text: "A Burton brewer sent up a boatload of ale to try the market.", resource: "beer", change: 12, locationId: "wharf" },
];

/** Opens a tick: resets the price comparison and lets the wider world intrude. */
export function beginTick(state: TownState, log: TickLog): void {
  const firstOfDay = (log.tick - 1) % TICKS_PER_DAY === 0;
  for (const resource of RESOURCES) {
    const entry = state.market[resource];
    entry.previousPrice = entry.price;
    if (firstOfDay) entry.dayOpenPrice = entry.price;
  }

  for (const agent of state.agents) {
    if (agent.status !== "bankrupt" || agent.dischargeTick === null) continue;
    if (log.tick < agent.dischargeTick) continue;
    const relief = Math.min(RULES.parishRelief, state.treasury);
    agent.status = "active";
    agent.dischargeTick = null;
    agent.pounds = toShilling(agent.pounds + relief);
    state.treasury = toShilling(state.treasury - relief);
    log.add(
      "discharge",
      `${agent.name} was discharged from bankruptcy with ${formatMoney(relief)} of parish relief to begin again.`,
      { agentId: agent.id, locationId: agent.locationId, data: { relief } },
    );
  }

  const rng = createRng(state.seed, log.tick, "tidings");
  if (firstOfDay && log.tick > 1 && rng.chance(0.4)) {
    const tiding = rng.pick(TIDINGS);
    adjustStock(state.market, tiding.resource, tiding.change);
    log.add("town", tiding.text, {
      locationId: tiding.locationId,
      data: { headline: tiding.headline, resource: tiding.resource, change: tiding.change },
    });
  }
}

/** Closes a tick: evening accounts, then price news and changes in standing. */
export function endTick(state: TownState, log: TickLog): void {
  if (isDayEnd(log.tick)) {
    settleHouseholds(state, log);
    shipExports(state, log);
  }
  reportPriceSwings(state, log);
  reviewBonds(state, log);
  for (const resource of RESOURCES) {
    const entry = state.market[resource];
    entry.history = [...entry.history, entry.price].slice(-RULES.historyLength);
  }
}

function settleHouseholds(state: TownState, log: TickLog): void {
  for (const agent of state.agents) {
    agent.energy = Math.min(100, agent.energy + RULES.nightEnergy);
    // Without fresh dealings, both affection and grievance slowly cool.
    for (const [id, regard] of Object.entries(agent.relationships)) {
      agent.relationships[id] = regard - Math.sign(regard);
    }
    if (agent.status === "bankrupt") continue;

    const interest = agent.debt > 0 ? Math.max(0.05, toShilling(agent.debt * RULES.dailyInterest)) : 0;
    agent.debt = toShilling(agent.debt + interest);

    let due: number = RULES.lodging + Math.max(0, agent.pounds - RULES.comfort) * RULES.luxury;
    for (const resource of RESOURCES) {
      const need = RULES.hearth[resource] ?? 0;
      const own = Math.min(need, agent.inventory[resource]);
      agent.inventory[resource] -= own;
      const missing = need - own;
      if (missing === 0) continue;
      due += state.market[resource].price * missing * (1 + RULES.householdMarkup);
      adjustStock(state.market, resource, -missing);
    }
    due = toShilling(due);

    const paid = Math.min(agent.pounds, due);
    agent.pounds = toShilling(agent.pounds - paid);
    state.treasury = toShilling(state.treasury + paid);
    const arrears = toShilling(due - paid);
    if (arrears > 0) agent.debt = toShilling(agent.debt + arrears);
    if (agent.debt > agent.creditLimit) declareBankrupt(state, agent, log);
  }
}

function declareBankrupt(state: TownState, agent: Agent, log: TickLog): void {
  const owed = agent.debt;
  let recovered = Math.min(agent.pounds, owed);
  agent.pounds = toShilling(agent.pounds - recovered);
  for (const resource of RESOURCES) {
    const quantity = agent.inventory[resource];
    if (quantity === 0) continue;
    recovered += quoteSell(state.market, resource, quantity, "exchange");
    adjustStock(state.market, resource, quantity);
    agent.inventory[resource] = 0;
  }
  // The bank takes the seized goods in place of the money it is owed.
  recovered = toShilling(Math.min(recovered, owed));
  agent.debt = 0;
  agent.status = "bankrupt";
  agent.bankruptcies += 1;
  agent.creditLimit = Math.max(12, toShilling(agent.creditLimit * 0.75));
  agent.dischargeTick = log.tick + 1 + RULES.bankruptcyDays * TICKS_PER_DAY;
  log.add(
    "bankruptcy",
    `${agent.name} was declared bankrupt, owing ${formatMoney(owed)}. The bailiffs recovered ${formatMoney(recovered)}.`,
    { agentId: agent.id, locationId: "exchange", data: { owed, recovered } },
  );
}

/** Townsfolk and distant buyers take goods away, more of them when prices are low. */
function shipExports(state: TownState, log: TickLog): void {
  const rng = createRng(state.seed, log.tick, "exports");
  const appetite: Record<Resource, number> = { coal: 0.06, iron: 0.18, cotton: 0.3, beer: 0.05 };
  let income = 0;
  for (const resource of RESOURCES) {
    const entry = state.market[resource];
    const pull = (entry.basePrice / entry.price) ** 1.5;
    const wanted = Math.round(entry.targetStock * appetite[resource] * pull * (0.75 + rng.next() * 0.5));
    const taken = Math.min(entry.stock, wanted);
    for (let i = 0; i < taken; i++) income += unitPrice(entry, entry.stock - i);
    adjustStock(state.market, resource, -taken);

    // When shelves are nearly bare, carriers find it worth the journey.
    if (entry.stock < entry.targetStock * 0.2) {
      const brought = Math.round(entry.targetStock * 0.15);
      income -= brought * entry.price * 0.8;
      adjustStock(state.market, resource, brought);
    }
  }
  // The Crown and the canal proprietors take their share of a full chest.
  const duty = state.treasury > 1200 ? (state.treasury - 1200) * 0.1 : 0;
  state.treasury = Math.max(0, toShilling(state.treasury + income - duty));
}

function reportPriceSwings(state: TownState, log: TickLog): void {
  const day = dayOfTick(log.tick);
  for (const resource of RESOURCES) {
    const entry = state.market[resource];
    if (entry.lastSwingDay === day) continue;
    const change = entry.price / entry.dayOpenPrice - 1;
    if (Math.abs(change) < RULES.swingThreshold) continue;
    entry.lastSwingDay = day;
    const percent = Math.round(Math.abs(change) * 100);
    const label = RESOURCE_LABEL[resource];
    const text =
      change > 0
        ? `The price of ${label} rose ${percent}% in a day to ${formatMoney(entry.price)}.`
        : `The price of ${label} fell ${percent}% in a day to ${formatMoney(entry.price)}.`;
    log.add("price_swing", text, {
      locationId: "exchange",
      data: { resource, change: Math.round(change * 100) / 100, price: entry.price },
    });
  }
}

function reviewBonds(state: TownState, log: TickLog): void {
  for (let i = 0; i < state.agents.length; i++) {
    for (let j = i + 1; j < state.agents.length; j++) {
      const a = state.agents[i]!;
      const b = state.agents[j]!;
      const ab = a.relationships[b.id] ?? 0;
      const ba = b.relationships[a.id] ?? 0;
      const bond = state.bonds.find((x) => x.a === a.id && x.b === b.id);

      if (bond) {
        const over =
          bond.kind === "alliance"
            ? Math.min(ab, ba) < RULES.bondFadesAt
            : Math.max(ab, ba) > -RULES.bondFadesAt;
        if (over) state.bonds = state.bonds.filter((x) => x !== bond);
        continue;
      }

      const place = a.locationId === b.locationId ? a.locationId : null;
      const who = { agentId: a.id, targetId: b.id, locationId: place };
      if (Math.min(ab, ba) >= RULES.allianceAt) {
        state.bonds.push({ a: a.id, b: b.id, kind: "alliance", sinceTick: log.tick });
        log.add("alliance", `${a.name} and ${b.name} are now firm allies.`, who);
      } else if (Math.max(ab, ba) <= RULES.rivalryAt) {
        state.bonds.push({ a: a.id, b: b.id, kind: "rivalry", sinceTick: log.tick });
        log.add("rivalry", `${a.name} and ${b.name} have become open rivals.`, who);
      }
    }
  }
}

/**
 * Checks the promises the engine makes about any state it produces.
 * Returns a list of broken promises, which should always be empty.
 */
export function checkInvariants(state: TownState): string[] {
  const problems: string[] = [];
  const whole = (n: number) => Number.isInteger(n) && n >= 0;
  const money = (n: number) => Number.isFinite(n) && n >= 0 && Math.abs(n * 20 - Math.round(n * 20)) < 1e-6;
  const ids = new Set(state.agents.map((agent) => agent.id));

  if (!money(state.treasury)) problems.push(`treasury is ${state.treasury}`);
  for (const resource of RESOURCES) {
    const entry = state.market[resource];
    if (!whole(entry.stock)) problems.push(`${resource} stock is ${entry.stock}`);
    if (!money(entry.price) || entry.price === 0) problems.push(`${resource} price is ${entry.price}`);
  }
  for (const agent of state.agents) {
    if (!money(agent.pounds)) problems.push(`${agent.id} holds ${agent.pounds}`);
    if (!money(agent.debt)) problems.push(`${agent.id} owes ${agent.debt}`);
    if (agent.debt > agent.creditLimit) problems.push(`${agent.id} owes more than the limit`);
    if (agent.energy < 0 || agent.energy > 100) problems.push(`${agent.id} has energy ${agent.energy}`);
    if (carried(agent) > RULES.carryLimit) problems.push(`${agent.id} carries too much`);
    if (!LOCATIONS.some((l) => l.id === agent.locationId)) problems.push(`${agent.id} is nowhere`);
    for (const resource of RESOURCES) {
      if (!whole(agent.inventory[resource])) problems.push(`${agent.id} has ${agent.inventory[resource]} ${resource}`);
    }
    for (const [id, regard] of Object.entries(agent.relationships)) {
      if (!ids.has(id) || id === agent.id) problems.push(`${agent.id} knows a stranger: ${id}`);
      if (regard < -100 || regard > 100) problems.push(`${agent.id} regards ${id} at ${regard}`);
    }
  }
  return problems;
}


