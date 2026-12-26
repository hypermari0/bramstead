/**
 * What there is to talk about at the Red Lion: the talk of the town about
 * third parties, what rankles with each person, and matters that have nothing
 * to do with trade. Everything about a named person is drawn from the recorded
 * state, so that gossip and quarrels have a cause. Nothing here changes the town.
 */
import { TICKS_PER_DAY } from "./calendar";
import { describeGoods, findAgent, netWorth } from "./engine";
import { formatMoney } from "./money";
import { createRng } from "./rng";
import { RESOURCES, type Agent, type Resource, type TownEvent, type TownState } from "./types";
import { isMerchant } from "./world";

export const TAVERN = {
  /** How far back the taproom's memory of events goes. */
  recentTicks: TICKS_PER_DAY * 2,
  hooks: 5,
  hooksPerPerson: 2,
  grievances: 3,
  /** A price this far over (or under) the listed one is talked of as greed. */
  dearPrice: 1.25,
  meanPrice: 0.75,
  /** What a merchant must make on goods for it to be remarked on. */
  margin: 1.2,
  /** Regard at or below which a dislike needs no other reason. */
  dislike: -12,
  /** How many times richer another must be before it is resented. */
  envy: 3,
} as const;

/** Something the town is saying about one person. */
export interface Hook {
  aboutId: string;
  text: string;
}

export interface Grievance {
  againstId: string;
  reasons: string[];
}

const TOPICS = [
  "the news from France, and whether such things could happen in England",
  "the price of bread and what the poor of the parish are to eat",
  "whether engines and frames will leave honest hands without work",
  "last Sunday's sermon, and who it was aimed at",
  "who in this town gives themselves airs, and who has earned them",
  "the fencing-in of the common",
  "the parish rates, and who ought to be paying more of them",
  "what a person's word is worth once they have money",
  "children sent down the pit and into the mill",
  "the lock-keeper, the landlord and others who are paid for sitting still",
  "how you came to this town, and whether you would do it again",
  "who would be missed in Bramstead, and who would not",
];

/** Two matters besides trade that are on this person's mind tonight. */
export function townTopics(state: TownState, agent: Agent): string[] {
  return createRng(state.seed, state.tick + 1, agent.id, "topics").shuffle(TOPICS).slice(0, 2);
}

function recent(state: TownState): TownEvent[] {
  return state.events.filter((e) => e.tick > state.tick + 1 - TAVERN.recentTicks);
}

/** The price a good was listed at when the tick of an event began. */
function listedAt(state: TownState, resource: Resource, tick: number): number {
  const { history, price } = state.market[resource];
  return history[history.length - 1 - (state.tick + 1 - tick)] ?? price;
}

/** Who named a grasping price in this event, to whom, and how it is told. Null when nobody did. */
function graspingPrice(state: TownState, event: TownEvent): { byId: string; toId: string; what: string } | null {
  const { outcome, accepted, side, quantity } = event.data;
  const countered = outcome === "countered";
  const named =
    (event.type === "matter" && (outcome === "opened" || countered)) || (event.type === "deal" && accepted === false);
  const resource = RESOURCES.find((r) => r === event.data.resource);
  // A counter is recorded with the terms it answers, so its own side is the other one.
  const total = countered ? event.data.counterTotal : event.data.total;
  if (!named || !resource || !event.agentId || !event.targetId) return null;
  if (typeof total !== "number" || typeof quantity !== "number" || total <= 0 || quantity <= 0) return null;
  const selling = (side === "sell") !== countered;
  const ratio = total / quantity / listedAt(state, resource, event.tick);
  if (selling ? ratio < TAVERN.dearPrice : ratio > TAVERN.meanPrice) return null;
  const goods = `${formatMoney(total)} for ${describeGoods(resource, quantity)}`;
  return {
    byId: event.agentId,
    toId: event.targetId,
    what: selling ? `asked ${goods}, well over the listed price` : `offered a mere ${goods}, well under the listed price`,
  };
}

/** What a merchant paid for each good lately, and what they got for it. */
function marginOf(events: TownEvent[], merchant: Agent): { resource: Resource; paid: number; got: number } | null {
  for (const resource of RESOURCES) {
    const sums = { buy: { quantity: 0, total: 0 }, sell: { quantity: 0, total: 0 } };
    for (const { type, data, agentId, targetId } of events) {
      const done = type === "trade" || (type === "deal" && data.accepted === true);
      if (!done || data.resource !== resource || (agentId !== merchant.id && targetId !== merchant.id)) continue;
      if (typeof data.total !== "number" || typeof data.quantity !== "number" || data.total <= 0) continue;
      const side = (data.side === "buy") === (agentId === merchant.id) ? "buy" : "sell";
      sums[side].quantity += data.quantity;
      sums[side].total += data.total;
    }
    if (sums.buy.quantity === 0 || sums.sell.quantity === 0) continue;
    const paid = sums.buy.total / sums.buy.quantity;
    const got = sums.sell.total / sums.sell.quantity;
    if (got >= paid * TAVERN.margin) return { resource, paid, got };
  }
  return null;
}

/**
 * The talk of the town: recorded facts about people other than `agent`, each
 * tied to the person it is about. What was done to `agent` is left out, since
 * that is a grievance and not gossip. Each person hears a different selection.
 */
export function gossipHooks(state: TownState, agent: Agent): Hook[] {
  const hooks: Hook[] = [];
  const events = recent(state);
  const add = (aboutId: string, tell: (name: string) => string) => {
    const about = findAgent(state, aboutId);
    if (about && about.id !== agent.id) hooks.push({ aboutId, text: tell(about.name) });
  };
  const nameOf = (id: string) => findAgent(state, id)?.name ?? id;

  for (const event of events) {
    const { agentId, targetId, data } = event;
    if (!agentId || !targetId || agentId === agent.id || targetId === agent.id) continue;
    if (event.type === "matter" && data.outcome === "refused") add(agentId, (n) => `${n} turned down ${nameOf(targetId)}'s offer.`);
    // An offer that lapsed is recorded under whoever made it. The talk is of whoever ignored it.
    if (event.type === "matter" && data.outcome === "expired") add(targetId, (n) => `${n} let ${nameOf(agentId)}'s offer lapse without a word of answer.`);
    if (data.outcome === "broken") add(agentId, (n) => `${n} did not make good their word to ${nameOf(targetId)}.`);
    if (data.outcome === "kept") add(agentId, (n) => `${n} kept their word to ${nameOf(targetId)}, and asked nothing for it.`);
    if (data.confront === true) add(agentId, (n) => `${n} had it out with ${nameOf(targetId)} before the whole taproom.`);
    const price = graspingPrice(state, event);
    if (price) add(price.byId, (n) => `${n} ${price.what}. It was ${nameOf(price.toId)} they said it to.`);
  }

  for (const bond of state.bonds) {
    if (state.tick + 1 - bond.sinceTick > TAVERN.recentTicks || bond.a === agent.id || bond.b === agent.id) continue;
    add(bond.a, (n) =>
      bond.kind === "alliance" ? `${n} and ${nameOf(bond.b)} are lately as thick as thieves.` : `${n} and ${nameOf(bond.b)} are lately at open war.`,
    );
  }

  for (const other of state.agents) {
    if (other.status === "bankrupt") add(other.id, (n) => `${n} is bankrupt, and the bailiffs have been.`);
    else if (other.debt > other.creditLimit * 0.5) add(other.id, (n) => `${n} owes the bank ${formatMoney(other.debt)}, more than half of all it will lend them.`);
    const margin = isMerchant(other) ? marginOf(events, other) : null;
    if (margin) {
      add(other.id, (n) => `${n} has been buying ${margin.resource} at about ${formatMoney(margin.paid)} and selling it at about ${formatMoney(margin.got)}, having made none of it.`);
    }
  }
  const byWealth = [...state.agents].sort((a, b) => netWorth(b, state) - netWorth(a, state));
  const [richest, middle] = [byWealth[0], byWealth[Math.floor(byWealth.length / 2)]];
  if (richest && middle && netWorth(richest, state) >= Math.max(1, netWorth(middle, state)) * 2) {
    add(richest.id, (n) => `${n} is now the richest person in town, worth more than twice what most here are.`);
  }

  const chosen: Hook[] = [];
  for (const hook of createRng(state.seed, state.tick + 1, agent.id, "hooks").shuffle(hooks)) {
    if (chosen.length >= TAVERN.hooks) break;
    if (chosen.some((h) => h.text === hook.text)) continue;
    if (chosen.filter((h) => h.aboutId === hook.aboutId).length >= TAVERN.hooksPerPerson) continue;
    chosen.push(hook);
  }
  return chosen;
}

/** What `agent` truly holds against others, heaviest first. Empty when they have no quarrel. */
export function grievances(state: TownState, agent: Agent): Grievance[] {
  const events = recent(state);
  const mine = Math.max(1, netWorth(agent, state));
  const found = state.agents.flatMap((other) => {
    if (other.id === agent.id) return [];
    const regard = agent.relationships[other.id] ?? 0;
    const slights = (agent.memories ?? []).filter((m) => m.agentId === other.id && m.weight < 0);
    const reasons = slights.map((m) => m.summary);
    let weight = slights.reduce((sum, m) => sum - m.weight, 0);

    if (state.bonds.some((b) => b.kind === "rivalry" && [b.a, b.b].includes(agent.id) && [b.a, b.b].includes(other.id))) {
      reasons.push("You are open rivals.");
      weight += 10;
    }
    for (const event of events) {
      const price = graspingPrice(state, event);
      if (price?.byId !== other.id || price.toId !== agent.id) continue;
      reasons.push(`They ${price.what}, and said it to you.`);
      weight += 4;
      break;
    }
    if (regard <= TAVERN.dislike) {
      reasons.push("You have thought ill of them for some time.");
      weight += -regard / 4;
    }
    // Riches alone are resented only in someone who is no friend.
    if (regard <= 0 && netWorth(other, state) >= mine * TAVERN.envy) {
      reasons.push("They have grown far richer than you.");
      weight += 1;
    }
    return reasons.length > 0 ? [{ againstId: other.id, reasons, weight }] : [];
  });
  return found
    .sort((a, b) => b.weight - a.weight)
    .slice(0, TAVERN.grievances)
    .map(({ againstId, reasons }) => ({ againstId, reasons: reasons.slice(0, 3) }));
}
