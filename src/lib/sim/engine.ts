/**
 * The rule book of Bramstead.
 *
 * Agents (whether driven by a language model or by the mock policy) only ever
 * propose actions. Every proposal is parsed, checked against the current
 * state, and applied here. Nothing else in the codebase changes a balance,
 * an inventory or a position.
 */
import { dayOfTick, isDayEnd, isFirstLight, isTavernNight, TICKS_PER_DAY } from "./calendar";
import { adjustStock, quoteBuy, quoteSell, unitPrice } from "./market";
import { formatMoney, toShilling } from "./money";
import { createRng } from "./rng";
import {
  applyIntention,
  coolToward,
  fadeMemories,
  forgetMatter,
  parseAnswer,
  parseIntention,
  parseProposal,
  regardAnchor,
  remember,
  SOCIAL,
  type AnswerInput,
  type IntentionChange,
  type ProposalInput,
} from "./social";
import {
  LOCATION_IDS,
  RESOURCES,
  TONES,
  type Action,
  type Agent,
  type Conversation,
  type EventType,
  type LocationId,
  type MarketPrice,
  type Matter,
  type Resource,
  type Speech,
  type Tone,
  type TownEvent,
  type TownState,
} from "./types";
import { getLocation, isMerchant, linkBetween, LOCATIONS, nextStep, practises, RECIPES, RULES } from "./world";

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
export function netWorth(
  agent: Pick<Agent, "pounds" | "debt" | "inventory">,
  state: { market: Record<Resource, Pick<MarketPrice, "price">> },
): number {
  const goods = RESOURCES.reduce(
    (sum, resource) => sum + agent.inventory[resource] * state.market[resource].price,
    0,
  );
  return toShilling(agent.pounds + goods - agent.debt);
}

export function totalDebt(state: { agents: Pick<Agent, "debt">[] }): number {
  return toShilling(state.agents.reduce((sum, agent) => sum + agent.debt, 0));
}

// ---------------------------------------------------------------------------
// Parsing: turns untrusted input into a well-formed action
// ---------------------------------------------------------------------------

/** Closing punctuation with any closing quotes, but not the full stop of a title such as "Mr." */
const SENTENCE_END = /(?<!\b(?:Mrs?|Ms|Dr|St|Rev|Messrs))[.!?]+["'”’)\]]*(?=\s|$)/g;

/** Shortens text to its last whole sentence within the limit or, failing that, to its last whole word and "…". */
function trimToSentence(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const ends = [...text.matchAll(SENTENCE_END)].map((match) => match.index + match[0].length);
  const sentenceEnd = ends.findLast((end) => end <= limit);
  if (sentenceEnd) return text.slice(0, sentenceEnd);
  // One place is kept for the ellipsis. Only a single word longer than the limit is ever cut.
  const wordEnd = text.lastIndexOf(" ", limit - 1);
  return `${text.slice(0, wordEnd > 0 ? wordEnd : limit - 1).replace(/[\s,;:–—-]+$/, "")}…`;
}

function cleanText(value: unknown, limit: number): string {
  if (typeof value !== "string") return "";
  const text = value
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return trimToSentence(text, limit);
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

/** The tone of a remark, however it was capitalised. Anything unknown is neutral. */
function asTone(value: unknown): Tone {
  return oneOf(TONES, typeof value === "string" ? value.trim().toLowerCase() : value) ?? "neutral";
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
      const tone = asTone(input.tone);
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
      tone: asTone(input.tone),
      aboutAgentId: typeof input.aboutAgentId === "string" && input.aboutAgentId ? input.aboutAgentId : null,
    },
  };
}

/**
 * Finds the one person meant by an id or a name: "silas-crowther", "Silas
 * Crowther", "Silas" or "Mr Crowther". Null when nobody, or more than one, fits.
 */
export function resolvePerson(state: TownState, value: string): string | null {
  const words = (text: string) => ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  const wanted = words(value);
  const only = (matches: Agent[]) => (matches.length === 1 ? matches[0]!.id : null);
  const full = state.agents.filter((a) => wanted.includes(words(a.id)) || wanted.includes(words(a.name)));
  if (full.length > 0) return only(full);
  const part = wanted.replace(/^ (mr|mrs|miss|ms|master|mistress) /, " ");
  return part.trim() ? only(state.agents.filter((a) => words(a.name).includes(part))) : null;
}

/**
 * Turns the names in a remark into ids. Someone unknown, the speaker or the
 * listener cannot be gossiped about: the words are still said, but as plain
 * talk between the two, so that a slip in an optional field costs nothing.
 */
function addressed<T extends { withAgentId: string; aboutAgentId?: string | null }>(state: TownState, agent: Agent, remark: T): T {
  const withAgentId = resolvePerson(state, remark.withAgentId) ?? remark.withAgentId;
  const named = remark.aboutAgentId ? resolvePerson(state, remark.aboutAgentId) : null;
  const aboutAgentId = named === agent.id || named === withAgentId ? null : named;
  return { ...remark, withAgentId, aboutAgentId: aboutAgentId ?? undefined };
}

// ---------------------------------------------------------------------------
// Validation: checks a well-formed action against the state of the town
// ---------------------------------------------------------------------------

/** Returns the reason an action is not allowed, or null when it is. */
export function validateAction(state: TownState, agent: Agent, action: Action): string | null {
  if (agent.status === "bankrupt" && !["move", "converse", "rest"].includes(action.type)) {
    return "a bankrupt may not trade until discharged";
  }
  if (isTavernNight(state.tick + 1)) {
    const closed = NIGHT_CLOSED[action.type];
    if (closed) return closed;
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
      if (!practises(agent, recipe.output)) return `${recipe.output} is not their trade, and the masters here will not let them at the work`;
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
      const proceeds = quoteSell(state.market, action.resource, action.quantity, agent.locationId, isMerchant(agent));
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
 * What is shut at night. At the Red Lion people talk, bargain face to face,
 * settle open matters (through a turn's answer and proposal), have it out with
 * a rival, or sit by the fire with a pint. Nobody works, travels or goes to
 * market or bank.
 */
const NIGHT_CLOSED: Partial<Record<Action["type"], string>> = {
  produce: "the works are banked down for the night",
  buy: "the market closed at the evening bell",
  sell: "the market closed at the evening bell",
  borrow: "the bank’s doors are shut for the night",
  repay: "the bank’s doors are shut for the night",
  move: "the night is for company, not for travelling",
};

/** The actions open to everyone at night. */
export const NIGHT_ACTIONS: readonly Action["type"][] = ["converse", "negotiate", "rest"];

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
  if (parsed.ok && parsed.value.type === "converse") parsed.value = addressed(state, agent, parsed.value);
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
      if (isTavernNight(log.tick) && here.id === "tavern") {
        drinkAtTheFire(state, agent, log);
        return;
      }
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
      const proceeds = quoteSell(state.market, action.resource, action.quantity, agent.locationId, isMerchant(agent));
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
        const terms =
          action.side === "buy" ? `offer of ${formatMoney(total)} for` : `price of ${formatMoney(total)} for`;
        // A fair offer that falls short is not thrown back: it is left open for a day,
        // so the other may take it, refuse it or name their own price on a later turn.
        const offer: ProposalInput = {
          kind: "offer",
          toAgentId: other.id,
          side: action.side,
          resource: action.resource,
          quantity: action.quantity,
          unitPrice: action.unitPrice,
          note: "",
        };
        const pending = !insulting && validateProposal(state, agent, offer, false) === null ? offer : null;
        if (pending) {
          const id = matterId(log);
          log.add("deal", `${other.name} would not agree at once to ${agent.name}’s ${terms} ${goods}, but will think it over.`, {
            ...at,
            targetId: other.id,
            data: { ...data, pending: true, matterId: id },
          });
          addMatter(state, agent, pending, log, 0, id);
          return;
        }
        changeRegard(other, agent, insulting ? -8 : -2);
        if (insulting) {
          remember(other, log.tick, {
            agentId: agent.id,
            kind: "offence",
            summary: `${agent.name} insulted me with a ${terms} ${goods}.`,
            weight: -6,
          });
        }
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

  const quoted = speech.message.length > 90 ? `${speech.message.slice(0, 87)}...` : speech.message;
  const night = isTavernNight(log.tick);
  // An answer to someone who spoke to the speaker earlier in this same tick.
  const reply = log.conversations.some((c) => c.speakerId === other.id && c.listenerId === agent.id);
  // Hard words at night to the face of a rival, or of someone who has given offence, are a
  // confrontation, and remembered as one. An offence given this same night does not count,
  // or every sharp answer to a confrontation would be another.
  const wronged = (agent.memories ?? []).some((m) => m.agentId === other.id && m.kind === "offence" && m.tick < log.tick);
  const confront =
    night && !about && speech.tone === "hostile" &&
    (wronged || isRival(state, agent.id, other.id) || (agent.relationships[other.id] ?? 0) <= RULES.rivalryAt / 2);
  const place = night && locationId === "tavern" ? " at the Red Lion" : "";
  if (about) {
    // Gossip draws two people together and moves opinion of the third.
    changeRegard(agent, other, 3);
    changeRegard(other, agent, 3);
    changeRegard(other, about, { friendly: 6, neutral: 0, hostile: -9 }[speech.tone]);
    // What is said of someone behind their back is not soon forgotten.
    remember(other, log.tick, {
      agentId: about.id,
      kind: "rumour",
      summary: `${agent.name} told me of ${about.name}: “${quoted}”`,
      weight: { friendly: 4, neutral: 0, hostile: -6 }[speech.tone],
      fromId: agent.id,
    });
  } else {
    changeRegard(agent, other, Math.round(warmth[speech.tone] * 0.7));
    changeRegard(other, agent, warmth[speech.tone]);
    if (speech.tone === "hostile") {
      remember(other, log.tick, {
        agentId: agent.id,
        kind: "offence",
        summary: confront
          ? `${agent.name} had it out with me before the whole taproom: “${quoted}”`
          : `${agent.name} spoke to me harshly: “${quoted}”`,
        weight: confront ? -7 : -5,
      });
    }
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
    ? `${agent.name} spoke to ${other.name} of ${about.name}${place}: “${speech.message}”`
    : confront
      ? `${agent.name} confronted ${other.name}${place}: “${speech.message}”`
      : `${agent.name} ${reply ? "answered" : "said to"} ${other.name}${place}: “${speech.message}”`;
  log.add(about ? "rumour" : "talk", summary, {
    agentId: agent.id,
    locationId,
    targetId: other.id,
    data: { tone: speech.tone, aboutId: about?.id ?? null, message: speech.message, night, reply, confront },
  });
}

function isRival(state: TownState, a: string, b: string): boolean {
  return state.bonds.some((bond) => bond.kind === "rivalry" && ((bond.a === a && bond.b === b) || (bond.a === b && bond.b === a)));
}

/** The tavern keeper, if she is behind her bar tonight. */
function keeperAt(state: TownState): Agent | undefined {
  return state.agents.find((a) => a.locationId === "tavern" && a.status === "active" && practises(a, "beer"));
}

/** A night's rest at the Red Lion: a pint by the fire, paid to the keeper when she is there and it can be afforded. */
function drinkAtTheFire(state: TownState, agent: Agent, log: TickLog): void {
  const at = { agentId: agent.id, locationId: "tavern" as LocationId };
  const keeper = keeperAt(state);
  if (keeper && keeper.id !== agent.id && agent.pounds >= RULES.pint) {
    agent.pounds = toShilling(agent.pounds - RULES.pint);
    keeper.pounds = toShilling(keeper.pounds + RULES.pint);
    changeRegard(agent, keeper, 1);
    changeRegard(keeper, agent, 1);
    log.add("rest", `${agent.name} took a pint by the fire at the Red Lion.`, {
      ...at,
      targetId: keeper.id,
      data: { night: true, pint: RULES.pint },
    });
    return;
  }
  const how = keeper?.id === agent.id ? "sat down at last by the fire of the Red Lion" : "dozed by the fire at the Red Lion";
  log.add("rest", `${agent.name} ${how}.`, { ...at, data: { night: true } });
}

/**
 * Applies a whole decision: the main action, then any remark made alongside it.
 *
 * Timing: a remark is addressed to someone at the agent's *starting* location,
 * so it is checked before the action runs and logged at that place, even if
 * the action is a move. It is delivered after the action, so the action's own
 * event stays first in the log. Alongside an action, speech costs no energy.
 *
 * A remark that is malformed or names no one present is silently dropped and
 * never affects the main action. It is also dropped when the action is itself a "converse", so nothing is said twice.
 */
export interface DecisionOutcome {
  action: Result<Action>;
  speech: Result<Speech> | null;
  /** Null when the turn made no proposal, answered nothing, or left its intention alone. */
  proposal: Result<Matter> | null;
  answer: Result<string> | null;
  intention: Result<string> | null;
}

export function applyDecision(
  state: TownState,
  agentId: string,
  decision: { action: unknown; speech?: unknown; proposal?: unknown; answer?: unknown; intention?: unknown },
  log: TickLog,
): DecisionOutcome {
  const agent = findAgent(state, agentId);
  if (!agent) {
    return { action: fail(`Unknown agent: ${agentId}`), speech: null, proposal: null, answer: null, intention: null };
  }
  const main = applyMainAndSpeech(state, agent, decision, log);
  return {
    ...main,
    // The optional fields of a turn cost nothing and never touch the main action.
    answer: present(decision.answer) ? answerMatter(state, agent, decision.answer, log) : null,
    proposal: present(decision.proposal) ? proposeMatter(state, agent, decision.proposal, log) : null,
    intention: present(decision.intention) ? changeIntention(agent, decision.intention, log.tick) : null,
  };
}

const present = (value: unknown) => value !== undefined && value !== null && value !== false && value !== "";

function applyMainAndSpeech(
  state: TownState,
  agent: Agent,
  decision: { action: unknown; speech?: unknown },
  log: TickLog,
): { action: Result<Action>; speech: Result<Speech> | null } {
  const agentId = agent.id;

  let remark: Speech | null = null;
  let dropped: Result<Speech> | null = null;
  if (decision.speech !== undefined && decision.speech !== null) {
    const parsed = parseSpeech(decision.speech);
    if (parsed.ok) parsed.value = addressed(state, agent, parsed.value);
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
// Open matters: offers and promises that outlast a single turn
// ---------------------------------------------------------------------------

function matterId(log: TickLog): string {
  return `m${log.tick}-${log.events.length}`;
}

function openBetween(state: TownState, fromId: string, toId: string): Matter | null {
  return (state.matters ?? []).find((m) => m.fromId === fromId && m.toId === toId) ?? null;
}

function closeMatter(state: TownState, matter: Matter): void {
  state.matters = (state.matters ?? []).filter((m) => m.id !== matter.id);
}

/** "4 bars of iron for £8 8s", or "as a gift" when nothing is asked. */
export function matterTerms(matter: Pick<Matter, "resource" | "quantity" | "unitPrice">): string {
  const total = toShilling(matter.unitPrice * matter.quantity);
  return total > 0
    ? `${describeGoods(matter.resource, matter.quantity)} for ${formatMoney(total)}`
    : `${describeGoods(matter.resource, matter.quantity)} as a gift`;
}

/** Checks that `agent` could make this proposal now. Returns the reason it cannot, or null. */
function validateProposal(state: TownState, agent: Agent, input: ProposalInput, counter: boolean): string | null {
  if (agent.status === "bankrupt") return "a bankrupt may make no bargains";
  const other = findAgent(state, input.toAgentId);
  if (!other || other.id === agent.id) return "there was no such person to propose to";
  if (other.status === "bankrupt") return `${other.name} is bankrupt and may not trade`;
  if (input.quantity > RULES.maxTradeQuantity) return "the lot was larger than any one bargain";
  const listed = state.market[input.resource].price;
  if (input.unitPrice > listed * 4 + 1) return "the price named was beyond all reason";
  if (!counter) {
    if (openBetween(state, agent.id, other.id)) return `they already have a matter open with ${other.name}`;
    const open = (state.matters ?? []).filter((m) => m.fromId === agent.id).length;
    if (open >= SOCIAL.maxOpenPerProposer) return "they already have as many matters open as they can mind";
  }
  const total = toShilling(input.unitPrice * input.quantity);
  if (input.kind === "offer") {
    if (input.side === "sell" && agent.inventory[input.resource] < input.quantity) {
      return `they had not so much ${input.resource} to offer`;
    }
    if (input.side === "buy" && agent.pounds < total) return "they had not the money to back the offer";
  }
  return null;
}

/** Records a new open matter. The caller has validated it. */
function addMatter(state: TownState, agent: Agent, input: ProposalInput, log: TickLog, round: number, id = matterId(log)): Matter {
  const matter: Matter = {
    id,
    kind: input.kind,
    fromId: agent.id,
    toId: input.toAgentId,
    side: input.side,
    resource: input.resource,
    quantity: input.quantity,
    unitPrice: input.unitPrice,
    note: input.note,
    createdTick: log.tick,
    expiresTick: log.tick + (input.kind === "promise" ? SOCIAL.promiseTicks : SOCIAL.offerTicks),
    round,
  };
  state.matters = [...(state.matters ?? []), matter];
  if (matter.kind === "promise") {
    const other = findAgent(state, matter.toId)!;
    remember(other, log.tick, {
      agentId: agent.id,
      kind: "promise",
      summary: `${agent.name} promised me ${matterTerms(matter)}, within two days.`,
      weight: 3,
      matterId: matter.id,
    });
  }
  return matter;
}

function matterData(matter: Matter, outcome: string, extra: Record<string, string | number | boolean | null> = {}) {
  return {
    matterId: matter.id,
    kind: matter.kind,
    outcome,
    side: matter.side,
    resource: matter.resource,
    quantity: matter.quantity,
    total: toShilling(matter.unitPrice * matter.quantity),
    ...extra,
  };
}

/** Handles the optional "proposal" field of a turn: a new offer or promise, sent by word to anyone. */
function proposeMatter(state: TownState, agent: Agent, raw: unknown, log: TickLog): Result<Matter> {
  const parsed = parseProposal(raw);
  if (!parsed.ok) return fail(parsed.reason);
  const refusal = validateProposal(state, agent, parsed.value, false);
  if (refusal) return fail(refusal);
  const id = matterId(log);
  const other = findAgent(state, parsed.value.toAgentId)!;
  const terms = matterTerms(parsed.value);
  const summary =
    parsed.value.kind === "promise"
      ? `${agent.name} promised ${other.name} ${terms}, to be handed over within two days.`
      : parsed.value.side === "sell"
        ? `${agent.name} offered to sell ${other.name} ${terms}.`
        : `${agent.name} offered to buy ${terms} from ${other.name}.`;
  log.add("matter", summary, {
    agentId: agent.id,
    targetId: other.id,
    locationId: agent.locationId,
    data: { matterId: id, kind: parsed.value.kind, outcome: "opened", side: parsed.value.side, resource: parsed.value.resource, quantity: parsed.value.quantity, total: toShilling(parsed.value.unitPrice * parsed.value.quantity) },
  });
  return { ok: true, value: addMatter(state, agent, parsed.value, log, 0, id) };
}

/**
 * Moves goods and money for a matter that is being settled. Returns which
 * party could not do their part, or null when the exchange was made.
 */
function settle(state: TownState, matter: Matter): { failed: "proposer" | "recipient"; reason: string } | null {
  const from = findAgent(state, matter.fromId)!;
  const to = findAgent(state, matter.toId)!;
  const [seller, buyer] = matter.side === "sell" ? [from, to] : [to, from];
  const total = toShilling(matter.unitPrice * matter.quantity);
  const party = (who: Agent) => (who.id === from.id ? "proposer" : "recipient");
  for (const who of [from, to]) {
    if (who.status === "bankrupt") return { failed: party(who), reason: `${who.name} is bankrupt and may not trade` };
  }
  if (seller.inventory[matter.resource] < matter.quantity) {
    return { failed: party(seller), reason: `${seller.name} had not the goods` };
  }
  if (buyer.pounds < total) return { failed: party(buyer), reason: `${buyer.name} had not the money` };
  if (carried(buyer) + matter.quantity > RULES.carryLimit) {
    return { failed: party(buyer), reason: `${buyer.name} had no room for the goods` };
  }
  buyer.pounds = toShilling(buyer.pounds - total);
  seller.pounds = toShilling(seller.pounds + total);
  seller.inventory[matter.resource] -= matter.quantity;
  buyer.inventory[matter.resource] += matter.quantity;
  return null;
}

/** The proposer could not make good what they offered or promised. */
function breakWord(state: TownState, matter: Matter, log: TickLog, why: string): void {
  const from = findAgent(state, matter.fromId)!;
  const to = findAgent(state, matter.toId)!;
  closeMatter(state, matter);
  const promised = matter.kind === "promise";
  changeRegard(to, from, promised ? -12 : -8);
  remember(to, log.tick, {
    agentId: from.id,
    kind: "offence",
    summary: promised
      ? `${from.name} broke their promise of ${matterTerms(matter)}.`
      : `${from.name} could not make good their offer of ${matterTerms(matter)}.`,
    weight: promised ? -12 : -8,
    matterId: matter.id,
  });
  log.add(
    "matter",
    promised
      ? `${from.name} broke their word to ${to.name}: the ${matterTerms(matter)} never came (${why}).`
      : `${from.name} could not make good their offer to ${to.name} of ${matterTerms(matter)} (${why}).`,
    { agentId: from.id, targetId: to.id, locationId: from.locationId, data: matterData(matter, "broken", { reason: why }) },
  );
}

/** Handles the optional "answer" field of a turn: accept, refuse, counter, keep or withdraw. */
function answerMatter(state: TownState, agent: Agent, raw: unknown, log: TickLog): Result<string> {
  const parsed = parseAnswer(raw);
  if (!parsed.ok) return fail(parsed.reason);
  const { matterId: id, reply, unitPrice }: AnswerInput = parsed.value;
  const matter = (state.matters ?? []).find((m) => m.id === id);
  if (!matter) return fail("no such matter is open");
  const from = findAgent(state, matter.fromId)!;
  const to = findAgent(state, matter.toId)!;
  const mine = matter.fromId === agent.id;
  const theirs = matter.toId === agent.id;
  if (!mine && !theirs) return fail("the matter is not theirs to answer");
  const who = { agentId: agent.id, targetId: mine ? to.id : from.id, locationId: agent.locationId };

  switch (reply) {
    case "accept": {
      if (!theirs || matter.kind !== "offer") return fail("only an offer made to them can be accepted");
      const problem = settle(state, matter);
      if (problem?.failed === "recipient") return fail(problem.reason);
      if (problem) {
        breakWord(state, matter, log, problem.reason);
        return { ok: true, value: "broken" };
      }
      closeMatter(state, matter);
      changeRegard(from, to, 6);
      changeRegard(to, from, 6);
      for (const [self, other] of [[from, to], [to, from]] as const) {
        remember(self, log.tick, {
          agentId: other.id,
          kind: "favour",
          summary: `${other.id === to.id ? `${to.name} took up my offer` : `I took up ${from.name}’s offer`}: ${matterTerms(matter)}.`,
          weight: 4,
          matterId: matter.id,
        });
      }
      const [seller, buyer] = matter.side === "sell" ? [from, to] : [to, from];
      log.add("deal", `${to.name} took up ${from.name}’s offer, and ${seller.name} let ${buyer.name} have ${matterTerms(matter)}.`, {
        agentId: from.id,
        targetId: to.id,
        locationId: agent.locationId,
        data: { ...matterData(matter, "accepted"), accepted: true },
      });
      return { ok: true, value: "accepted" };
    }

    case "refuse": {
      if (!theirs) return fail("only a matter put to them can be refused");
      closeMatter(state, matter);
      if (matter.kind === "promise") {
        forgetMatter(to, matter.id);
        log.add("matter", `${to.name} released ${from.name} from their promise of ${matterTerms(matter)}.`, {
          ...who,
          data: matterData(matter, "released"),
        });
        return { ok: true, value: "released" };
      }
      changeRegard(from, to, -2);
      remember(from, log.tick, {
        agentId: to.id,
        kind: "offence",
        summary: `${to.name} turned down my offer of ${matterTerms(matter)}.`,
        weight: -3,
        matterId: matter.id,
      });
      log.add("matter", `${to.name} refused ${from.name}’s offer of ${matterTerms(matter)}.`, {
        ...who,
        data: matterData(matter, "refused"),
      });
      return { ok: true, value: "refused" };
    }

    case "counter": {
      if (!theirs || matter.kind !== "offer") return fail("only an offer made to them can be countered");
      if (matter.round >= SOCIAL.maxRounds) return fail("the haggling has gone on long enough: take it or leave it");
      const counter: ProposalInput = {
        kind: "offer",
        toAgentId: from.id,
        side: matter.side === "sell" ? "buy" : "sell",
        resource: matter.resource,
        quantity: matter.quantity,
        unitPrice: unitPrice!,
        note: "",
      };
      const refusal = validateProposal(state, agent, counter, true);
      if (refusal) return fail(refusal);
      closeMatter(state, matter);
      const next = matterId(log);
      log.add("matter", `${to.name} answered ${from.name}’s offer with a price of their own: ${matterTerms(counter)}.`, {
        ...who,
        data: matterData(matter, "countered", { counterId: next, counterTotal: toShilling(counter.unitPrice * counter.quantity) }),
      });
      addMatter(state, agent, counter, log, matter.round + 1, next);
      return { ok: true, value: "countered" };
    }

    case "keep": {
      if (!mine || matter.kind !== "promise") return fail("only their own promise can be kept");
      // Whoever is promised goods never agreed to a price, so none may be taken from them.
      if (matter.unitPrice > 0) return fail("a price must be accepted by the one who is to pay it");
      const problem = settle(state, matter);
      if (problem?.failed === "proposer") return fail(problem.reason);
      if (problem) {
        // Not the promiser's fault: the matter stays open, and lapses without blame.
        matter.attempted = true;
        return fail(problem.reason);
      }
      closeMatter(state, matter);
      changeRegard(to, from, 10);
      changeRegard(from, to, 3);
      remember(to, log.tick, {
        agentId: from.id,
        kind: "favour",
        summary: `${from.name} kept their word and let me have ${matterTerms(matter)}.`,
        weight: 8,
        matterId: matter.id,
      });
      log.add("deal", `${from.name} kept their word to ${to.name}: ${matterTerms(matter)}.`, {
        agentId: from.id,
        targetId: to.id,
        locationId: agent.locationId,
        data: { ...matterData(matter, "kept"), accepted: true },
      });
      return { ok: true, value: "kept" };
    }

    case "withdraw": {
      if (!mine) return fail("only their own matter can be withdrawn");
      if (matter.kind === "promise") {
        breakWord(state, matter, log, "they went back on it");
        return { ok: true, value: "broken" };
      }
      closeMatter(state, matter);
      log.add("matter", `${from.name} withdrew their offer to ${to.name} of ${matterTerms(matter)}.`, {
        ...who,
        data: matterData(matter, "withdrawn"),
      });
      return { ok: true, value: "withdrawn" };
    }
  }
}

/** Closes matters whose time is up: unanswered offers lapse, unkept promises are broken. */
function expireMatters(state: TownState, log: TickLog): void {
  for (const matter of [...(state.matters ?? [])]) {
    if (matter.expiresTick > log.tick) continue;
    const from = findAgent(state, matter.fromId);
    const to = findAgent(state, matter.toId);
    if (!from || !to) {
      closeMatter(state, matter);
      continue;
    }
    const who = { agentId: from.id, targetId: to.id, locationId: from.locationId };
    if (matter.kind === "promise") {
      if (matter.attempted) {
        closeMatter(state, matter);
        forgetMatter(to, matter.id);
        log.add("matter", `${from.name}’s promise to ${to.name} of ${matterTerms(matter)} lapsed, for ${to.name} could not take delivery.`, {
          ...who,
          data: matterData(matter, "lapsed"),
        });
      } else {
        breakWord(state, matter, log, "the time ran out");
      }
      continue;
    }
    closeMatter(state, matter);
    changeRegard(from, to, -2);
    remember(from, log.tick, {
      agentId: to.id,
      kind: "offence",
      summary: `${to.name} never answered my offer of ${matterTerms(matter)}.`,
      weight: -2,
      matterId: matter.id,
    });
    log.add("matter", `${from.name}’s offer to ${to.name} of ${matterTerms(matter)} went unanswered and lapsed.`, {
      ...who,
      data: matterData(matter, "expired"),
    });
  }
}

/** Handles the optional "intention" field: the agent's own purpose, set, revised, finished or dropped. */
function changeIntention(agent: Agent, raw: unknown, tick: number): Result<string> {
  const change: IntentionChange | null = parseIntention(raw);
  if (!change) return fail("the intention could not be understood");
  const { outcome } = applyIntention(agent, change, tick);
  return outcome === "none" ? fail("they had no intention to finish") : { ok: true, value: outcome };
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

  if (isFirstLight(log.tick)) walkHome(state, log);
  if (isTavernNight(log.tick)) gatherAtTheTavern(state, log);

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

/**
 * At nightfall everyone who still has the legs for it goes to the Red Lion,
 * wherever they are, so the turn is spent in company and not on the road.
 * Those too worn out to stir stay where they are and sleep.
 */
function gatherAtTheTavern(state: TownState, log: TickLog): void {
  for (const agent of state.agents) {
    if (agent.locationId === "tavern" || agent.energy < RULES.nightOutEnergy) continue;
    const from = getLocation(agent.locationId);
    agent.locationId = "tavern";
    const summary = `${agent.name} went down from ${from.name} to the Red Lion for the evening.`;
    log.add("move", summary, {
      agentId: agent.id,
      locationId: "tavern",
      data: { from: from.id, to: "tavern", destination: "tavern", link: "road", night: true },
    });
    agent.recentActions = [...agent.recentActions, { tick: log.tick, text: summary }].slice(-8);
  }
}

/** At first light those who spent the night at the Red Lion go back to where they were working. */
function walkHome(state: TownState, log: TickLog): void {
  const went = new Map<string, LocationId>();
  for (const event of state.events) {
    if (event.tick !== log.tick - 1 || event.type !== "move" || event.data.night !== true || !event.agentId) continue;
    const from = event.data.from;
    if (typeof from === "string" && (LOCATION_IDS as readonly string[]).includes(from)) went.set(event.agentId, from as LocationId);
  }
  for (const agent of state.agents) {
    const home = went.get(agent.id);
    if (!home || agent.locationId !== "tavern" || home === "tavern") continue;
    agent.locationId = home;
    const summary = `${agent.name} went back from the Red Lion to ${getLocation(home).name} at first light.`;
    log.add("move", summary, {
      agentId: agent.id,
      locationId: home,
      data: { from: "tavern", to: home, destination: home, link: "road", homeward: true },
    });
    agent.recentActions = [...agent.recentActions, { tick: log.tick, text: summary }].slice(-8);
  }
}

/** Closes a tick: evening accounts, then price news and changes in standing. */
export function endTick(state: TownState, log: TickLog): void {
  if (isDayEnd(log.tick)) {
    settleHouseholds(state, log);
    shipExports(state, log);
  }
  expireMatters(state, log);
  reportPriceSwings(state, log);
  reviewBonds(state, log);
  for (const resource of RESOURCES) {
    const entry = state.market[resource];
    entry.history = [...entry.history, entry.price].slice(-RULES.historyLength);
  }
}

function settleHouseholds(state: TownState, log: TickLog): void {
  const deliveries = new Map<string, { merchant: Agent; resource: Resource; quantity: number; total: number }>();
  for (const agent of state.agents) {
    agent.energy = Math.min(100, agent.energy + RULES.nightEnergy);
    // Without fresh dealings, affection and grievance slowly cool, but only as
    // far as what is remembered of that person allows: a broken promise or a
    // kept one holds regard where it is until the memory of it fades.
    fadeMemories(agent, log.tick);
    for (const [id, regard] of Object.entries(agent.relationships)) {
      agent.relationships[id] = coolToward(regard, regardAnchor(agent, id));
    }
    if (agent.status === "bankrupt") continue;

    const interest = agent.debt > 0 ? Math.max(0.05, toShilling(agent.debt * RULES.dailyInterest)) : 0;
    agent.debt = toShilling(agent.debt + interest);

    let due: number = RULES.lodging + Math.max(0, agent.pounds - RULES.comfort) * RULES.luxury;
    for (const resource of RESOURCES) {
      const need = RULES.hearth[resource] ?? 0;
      const own = Math.min(need, agent.inventory[resource]);
      agent.inventory[resource] -= own;
      let missing = need - own;
      if (missing === 0) continue;
      missing -= deliverToDoor(state, agent, resource, missing, deliveries);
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
  for (const { merchant, resource, quantity, total } of deliveries.values()) {
    log.add("trade", `${merchant.name} brought ${describeGoods(resource, quantity)} to the town’s doors for ${formatMoney(total)}.`, {
      agentId: merchant.id,
      locationId: merchant.locationId,
      data: { side: "sell", resource, quantity, total, delivered: true },
    });
  }
}

/**
 * The carrying trade. What a household lacks at night is brought to the door
 * by a merchant who has it to spare, at the listed price and the usual
 * markup, rather than sent for from the market. The household pays the
 * merchant, so long as it can pay at once. Returns how many units were brought.
 */
function deliverToDoor(
  state: TownState,
  agent: Agent,
  resource: Resource,
  missing: number,
  deliveries: Map<string, { merchant: Agent; resource: Resource; quantity: number; total: number }>,
): number {
  const unit = toShilling(state.market[resource].price * (1 + RULES.householdMarkup));
  let brought = 0;
  while (brought < missing && agent.pounds >= unit) {
    const spare = (m: Agent) => m.inventory[resource] - (RULES.hearth[resource] ?? 0);
    const merchant = state.agents
      .filter((m) => m.id !== agent.id && m.status === "active" && isMerchant(m) && spare(m) > 0)
      .sort((a, b) => spare(b) - spare(a))[0];
    if (!merchant) break;
    merchant.inventory[resource] -= 1;
    merchant.pounds = toShilling(merchant.pounds + unit);
    agent.pounds = toShilling(agent.pounds - unit);
    brought += 1;
    const key = `${merchant.id}:${resource}`;
    const entry = deliveries.get(key) ?? { merchant, resource, quantity: 0, total: 0 };
    entry.quantity += 1;
    entry.total = toShilling(entry.total + unit);
    deliveries.set(key, entry);
  }
  return brought;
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
    if ((agent.memories ?? []).length > SOCIAL.memoryLimit) problems.push(`${agent.id} remembers too much`);
    for (const note of agent.memories ?? []) {
      if (!ids.has(note.agentId) || note.agentId === agent.id) problems.push(`${agent.id} remembers a stranger: ${note.agentId}`);
    }
  }
  for (const matter of state.matters ?? []) {
    if (!ids.has(matter.fromId) || !ids.has(matter.toId) || matter.fromId === matter.toId) {
      problems.push(`matter ${matter.id} is between strangers`);
    }
    if (!whole(matter.quantity) || matter.quantity === 0) problems.push(`matter ${matter.id} is for ${matter.quantity}`);
    if (matter.kind === "promise" && matter.unitPrice !== 0) problems.push(`matter ${matter.id} is a promise with a price`);
  }
  return problems;
}


