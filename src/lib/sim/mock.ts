/**
 * A deterministic stand-in for the language model.
 *
 * It weighs what is possible right now (work, trade, credit, company) and
 * takes the most attractive option. It has no plan beyond the next step, and
 * its proposals go through the same engine checks as any others.
 */
import { phaseOfTick } from "./calendar";
import { carried, findAgent, outputOf, reservationPrice, skillAt, validateAction } from "./engine";
import { quoteBuy, quoteSell } from "./market";
import { toShilling } from "./money";
import { createRng, type Rng } from "./rng";
import { mattersFor, SOCIAL } from "./social";
import {
  RESOURCES,
  type Action,
  type Agent,
  type Decision,
  type LocationId,
  type Resource,
  type TownState,
} from "./types";
import { getLocation, nextStep, RECIPES, RULES } from "./world";

interface Option {
  score: number;
  action: Action;
  thought: string;
}

const MARKETS: LocationId[] = ["wharf", "exchange"];
const BATCHES = 3;

function firstName(agent: Agent): string {
  return agent.name.split(" ")[0]!;
}

function distance(from: LocationId, to: LocationId): number {
  let steps = 0;
  let at: LocationId | null = from;
  while (at !== to) {
    at = nextStep(at, to);
    if (at === null) break;
    steps++;
  }
  return steps;
}

function nearestMarket(from: LocationId, rng: Rng): LocationId {
  const nearest = Math.min(...MARKETS.map((market) => distance(from, market)));
  return rng.pick(MARKETS.filter((market) => distance(from, market) === nearest));
}

/** Expected profit of one spell of work at today's listed prices. */
function margin(state: TownState, agent: Agent, resource: Resource): number {
  const recipe = RECIPES[resource];
  const income = outputOf(agent, resource) * state.market[resource].price * 0.85;
  const cost = RESOURCES.reduce(
    (sum, input) => sum + (recipe.inputs[input] ?? 0) * state.market[input].price,
    0,
  );
  return income - cost;
}

/** Dealers have no craft of their own and live by carrying goods to where they are wanted. */
function isDealer(agent: Agent): boolean {
  return !RESOURCES.some((resource) => (agent.skills[resource] ?? 0) >= 1);
}

/** The trade an agent would follow today, or null for those who live by carrying and dealing. */
function chooseTrade(state: TownState, agent: Agent): Resource | null {
  let best: Resource | null = null;
  let bestValue = 0;
  // An empty purse makes a labourer of anyone.
  const purse = agent.pounds + RESOURCES.reduce((sum, r) => sum + agent.inventory[r] * state.market[r].price, 0);
  const poor = purse < 26;
  for (const resource of RESOURCES) {
    const skill = skillAt(agent, resource);
    if (skill < 0.7 && !poor) continue;
    // People keep to the work they know unless another pays plainly better.
    const value = margin(state, agent, resource) * (skill >= 1 ? 2.2 : 1);
    if (value > bestValue) [best, bestValue] = [resource, value];
  }
  return isDealer(agent) && !poor && bestValue < 11 ? null : best;
}

function reserveFor(resource: Resource, trade: Resource | null): number {
  const hearth = (RULES.hearth[resource] ?? 0) * 2;
  return hearth + (trade ? (RECIPES[trade].inputs[resource] ?? 0) * BATCHES : 0);
}

function largestAffordable(
  state: TownState,
  resource: Resource,
  wanted: number,
  budget: number,
  at: LocationId,
): number {
  let quantity = Math.min(wanted, state.market[resource].stock, RULES.maxTradeQuantity);
  while (quantity > 0 && quoteBuy(state.market, resource, quantity, at) > budget) quantity--;
  return Math.max(0, quantity);
}

export function decideMock(state: TownState, agentId: string): Decision {
  const agent = findAgent(state, agentId);
  if (!agent) throw new Error(`Unknown agent: ${agentId}`);
  const tick = state.tick + 1;
  const rng = createRng(state.seed, tick, agentId, "mock");
  const options = agent.status === "bankrupt" ? idleOptions(state, agent, rng) : listOptions(state, agent, rng);

  const best = options
    .filter((option) => validateAction(state, agent, option.action) === null)
    .map((option) => ({ ...option, score: option.score * (0.8 + rng.next() * 0.4) }))
    .sort((a, b) => b.score - a.score)[0];

  const answer = agent.status === "bankrupt" ? null : answerMatters(state, agent);
  if (!best) {
    return { thought: "I can do no more today.", action: { type: "rest" }, answer, source: "mock" };
  }
  return { thought: best.thought, action: best.action, answer, source: "mock" };
}

/**
 * Answers the most pressing open matter, if any: keeps a promise it can keep,
 * and takes, counters or refuses an offer by the same reckoning it uses when
 * haggling face to face.
 */
export function answerMatters(state: TownState, agent: Agent): { matterId: string; reply: string; unitPrice?: number } | null {
  const { toMe, fromMe } = mattersFor(state, agent.id);
  const keepable = fromMe.find((m) => m.kind === "promise" && agent.inventory[m.resource] >= m.quantity);
  if (keepable) return { matterId: keepable.id, reply: "keep" };

  const offer = toMe.find((m) => m.kind === "offer");
  if (!offer) return null;
  const role = offer.side === "sell" ? "buyer" : "seller";
  const total = toShilling(offer.unitPrice * offer.quantity);
  const able =
    role === "buyer"
      ? agent.pounds >= total && carried(agent) + offer.quantity <= RULES.carryLimit
      : agent.inventory[offer.resource] >= offer.quantity;
  if (!able) return { matterId: offer.id, reply: "refuse" };
  const limit = reservationPrice(state, agent, offer.fromId, role, offer.resource);
  const fair = role === "buyer" ? offer.unitPrice <= limit : offer.unitPrice >= limit;
  if (fair) return { matterId: offer.id, reply: "accept" };
  const gap = Math.abs(offer.unitPrice - limit) / Math.max(limit, 0.05);
  if (offer.round < SOCIAL.maxRounds && gap <= 0.3 && limit > 0) {
    return { matterId: offer.id, reply: "counter", unitPrice: limit };
  }
  return { matterId: offer.id, reply: "refuse" };
}

function idleOptions(state: TownState, agent: Agent, rng: Rng): Option[] {
  const options = talkOptions(state, agent, rng).map((o) => ({ ...o, score: o.score + 0.3 }));
  options.push({
    score: 0.55,
    action: { type: "rest" },
    thought: rng.pick([
      "They took even the kettle. I shall sit until they let me stand.",
      "No man will look at me straight. They were civil enough when I was buying.",
      "The parish feeds me, and makes sure that I know it.",
    ]),
  });
  const step = nextStep(agent.locationId, "tavern");
  if (step) {
    options.push({
      score: 0.7,
      action: { type: "move", to: step },
      thought: "There is a fire at the Red Lion, and nobody is charged for sitting near it.",
    });
  }
  return options;
}

function listOptions(state: TownState, agent: Agent, rng: Rng): Option[] {
  const here = getLocation(agent.locationId);
  const trade = chooseTrade(state, agent);
  const { market } = state;
  const evening = phaseOfTick(state.tick + 1) === "Evening";
  const options: Option[] = [];

  options.push({
    score: agent.energy < 25 ? 1.6 : 0.12 + (100 - agent.energy) / 260 + (evening ? 0.1 : 0),
    action: { type: "rest" },
    thought: rng.pick([
      "My hands have stopped listening to me. I will sit a while.",
      "Nothing done tired is done well.",
      "An hour’s rest costs less than a day’s mistake.",
    ]),
  });

  // Work
  if (here.produces) {
    const profit = margin(state, agent, here.produces);
    const held = agent.inventory[here.produces];
    if (profit > 0) {
      options.push({
        score: Math.min(1.5, 0.5 + profit / 14) * (held >= 16 ? 0.35 : 1) * (here.produces === trade ? 1 : 0.6),
        action: { type: "produce" },
        thought: workThought(here.produces, market[here.produces].price / market[here.produces].basePrice, rng),
      });
    }
  }

  // The market
  for (const resource of here.marketGoods) {
    const entry = market[resource];
    const ratio = entry.price / entry.basePrice;
    const reserve = reserveFor(resource, trade);
    const surplus = Math.min(agent.inventory[resource] - reserve, RULES.maxTradeQuantity);
    const atSource = here.produces === resource;

    // A dealer who sells at the works gate, or into a glut, only gives money away.
    const patient = isDealer(agent) && agent.pounds >= 8 && (atSource || ratio < 0.95);

    if (surplus >= 2 && !patient) {
      const proceeds = quoteSell(market, resource, surplus, here.id);
      const eager = agent.pounds < 8 ? 1.5 : 1;
      options.push({
        score: Math.min(1.5, 0.35 + proceeds / 22) * eager * (atSource ? 0.5 : 1) * Math.min(1.2, ratio),
        action: { type: "sell", resource, quantity: surplus },
        thought:
          ratio > 1.15
            ? rng.pick([
                `${cap(resource)} is dear today. I would be a fool to carry it home again.`,
                `They are short of ${resource}. Let them pay for being short.`,
              ])
            : rng.pick([
                `The price of ${resource} is only fair, but coin does not spoil in a cellar.`,
                `Better to sell ${resource} now than to guard it.`,
              ]),
      });
    }

    const needed = reserve - agent.inventory[resource];
    const isInput = trade !== null && (RECIPES[trade].inputs[resource] ?? 0) > 0;
    if (needed > 0 && (isInput || agent.pounds > 12)) {
      const quantity = largestAffordable(state, resource, needed, agent.pounds - 2, here.id);
      if (quantity > 0) {
        options.push({
          score: isInput ? 1.1 : 0.4,
          action: { type: "buy", resource, quantity },
          thought: isInput
            ? rng.pick([
                `I cannot work without ${resource}, and wishing has never filled a cart.`,
                `${cap(resource)} first. The rest of the day follows from it.`,
              ])
            : `A house needs ${resource} whatever the price.`,
        });
      }
    }

    // Dealers buy where a good is made, or anywhere it has fallen below its worth.
    if (trade === null && ratio < (atSource ? 1.2 : 0.82) && carried(agent) < 8) {
      const budget = agent.pounds * (0.35 + agent.traits.boldness * 0.35);
      const quantity = largestAffordable(state, resource, 12, budget, here.id);
      if (quantity >= 3) {
        options.push({
          score: 0.95 + (1 - ratio) * 0.8,
          action: { type: "buy", resource, quantity },
          thought: rng.pick([
            `${cap(resource)} at this price will not last. Someone downstream will want it.`,
            `I do not need ${resource}. I need the person who does.`,
            `Buy when they yawn, sell when they shout.`,
          ]),
        });
      }
    }
  }

  // Credit
  if (here.id === "exchange") {
    const room = agent.creditLimit - agent.debt;
    if (agent.pounds < 9 + agent.traits.boldness * 8 && room > 6) {
      const amount = Math.floor(Math.min(room * 0.6, 12 + agent.traits.boldness * 20));
      options.push({
        score: 1.15 - agent.traits.thrift * 0.4,
        action: { type: "borrow", amount },
        thought: rng.pick([
          "Debt is a rope. It will pull a man out of a well as readily as it will hang him.",
          "I will borrow today and be angry about it on Saturday.",
          "With a little coin behind me I could buy in quantity. That is all this is.",
        ]),
      });
    }
    const spare = agent.pounds - 16;
    if (agent.debt > 0 && spare > 4) {
      options.push({
        score: 0.8 + agent.traits.thrift * 0.6,
        action: { type: "repay", amount: toShilling(Math.min(spare, agent.debt)) },
        thought: rng.pick([
          "Two in the hundred, every day. I would sooner feed a wolf.",
          "I shall sleep better with my name off that page.",
        ]),
      });
    }
  }

  options.push(...bargainOptions(state, agent, trade, rng));
  options.push(...talkOptions(state, agent, rng).map((o) => ({ ...o, score: o.score + (evening ? 0.25 : 0) })));

  const journey = chooseDestination(state, agent, trade, evening, rng);
  const step = nextStep(agent.locationId, journey.to);
  if (step) options.push({ score: journey.score, action: { type: "move", to: step }, thought: journey.thought });

  return options;
}

function cap(word: string): string {
  return word[0]!.toUpperCase() + word.slice(1);
}

function workThought(resource: Resource, ratio: number, rng: Rng): string {
  if (ratio > 1.25) {
    return rng.pick([
      `With ${resource} at such a price I would work by moonlight.`,
      `The town is crying out for ${resource}. Good. Let me answer.`,
    ]);
  }
  const lines: Record<Resource, string[]> = {
    coal: [
      "The seam runs thick on the east side. I will follow it until the lamp gutters.",
      "Another corve, and another. The hill has plenty left.",
    ],
    iron: [
      "She is drawing well this morning. I will cast while the heat holds.",
      "Good iron rings when you strike it. This batch will ring.",
    ],
    cotton: [
      "The frames are running sweetly. I dare not stop to admire them.",
      "Tight weave, straight edge. Let them find fault with that.",
    ],
    beer: [
      "The copper is hot and the hops are dry. We brew.",
      "By nightfall they will be thirsty. They always are.",
    ],
  };
  return rng.pick(lines[resource]);
}

function chooseDestination(
  state: TownState,
  agent: Agent,
  trade: Resource | null,
  evening: boolean,
  rng: Rng,
): { to: LocationId; score: number; thought: string } {
  if (evening && rng.chance(agent.traits.sociability * 0.45)) {
    return {
      to: "tavern",
      score: 0.95,
      thought: rng.pick([
        "I will hear more in an hour at the Red Lion than in a week of reading.",
        "The day is spent. I may as well spend a little of the evening too.",
      ]),
    };
  }
  if (agent.debt > 0 && agent.pounds > 22 + agent.debt * 0.5) {
    return { to: "exchange", score: 0.8, thought: "I have the money now. Best pay the bank before I think of a better use for it." };
  }
  if (agent.pounds < 6 && carried(agent) < 8 && agent.creditLimit - agent.debt > 8) {
    return { to: "exchange", score: 0.9, thought: "My purse is light. I must speak to the bank, and speak politely." };
  }

  if (trade === null) {
    const goods = RESOURCES.reduce(
      (sum, resource) => sum + Math.max(0, agent.inventory[resource] - reserveFor(resource, null)),
      0,
    );
    if (goods >= 5) {
      const to = agent.locationId === "wharf" ? "exchange" : nearestMarket(agent.locationId, rng);
      return { to, score: 0.85, thought: "The goods are bought. Now to find where they are wanted." };
    }
    const cheapest = [...RESOURCES].sort(
      (a, b) =>
        state.market[a].price / state.market[a].basePrice - state.market[b].price / state.market[b].basePrice,
    )[rng.chance(0.7) ? 0 : 1]!;
    return {
      to: RECIPES[cheapest].locationId,
      score: 0.8,
      thought: `${cap(cheapest)} is lying cheap. I will go to the source before others think of it.`,
    };
  }

  const recipe = RECIPES[trade];
  const stocked = RESOURCES.every((r) => agent.inventory[r] >= (recipe.inputs[r] ?? 0));
  const made = agent.inventory[trade] - (RULES.hearth[trade] ?? 0) * 2;
  if (made >= 10 || (made >= 4 && !stocked)) {
    return {
      to: nearestMarket(agent.locationId, rng),
      score: 0.95,
      thought: rng.pick([
        `I have ${trade} enough to sell. It does no good sitting under a sheet.`,
        "To market, before the price hears that I am coming.",
      ]),
    };
  }
  if (!stocked) {
    const missing = RESOURCES.find((r) => agent.inventory[r] < (recipe.inputs[r] ?? 0))!;
    return {
      to: nearestMarket(agent.locationId, rng),
      score: 0.9,
      thought: `No ${missing}, no work. I must go and find some.`,
    };
  }
  return {
    to: recipe.locationId,
    score: 0.9,
    thought: rng.pick(["Everything I need is on the cart. Back to work.", "Enough talk and trading. There is work waiting."]),
  };
}

function companions(state: TownState, agent: Agent): Agent[] {
  return state.agents.filter((other) => other.id !== agent.id && other.locationId === agent.locationId);
}

function bargainOptions(state: TownState, agent: Agent, trade: Resource | null, rng: Rng): Option[] {
  const options: Option[] = [];
  for (const other of companions(state, agent)) {
    if (other.status === "bankrupt") continue;
    if ((agent.relationships[other.id] ?? 0) < -40) continue;
    const theirTrade = chooseTrade(state, other);

    for (const resource of RESOURCES) {
      const listed = state.market[resource].price;
      const wanted = reserveFor(resource, trade) - agent.inventory[resource];
      const theirSpare = other.inventory[resource] - reserveFor(resource, theirTrade);
      if (trade && (RECIPES[trade].inputs[resource] ?? 0) > 0 && wanted > 0 && theirSpare > 0) {
        const unit = toShilling(listed * (0.92 + rng.next() * 0.16));
        const quantity = Math.min(wanted, theirSpare, Math.floor((agent.pounds - 2) / unit));
        if (quantity > 0) {
          options.push({
            score: 1.05,
            action: { type: "negotiate", withAgentId: other.id, side: "buy", resource, quantity, unitPrice: unit },
            thought: `${firstName(other)} has ${resource} to spare, and there is no clerk between us to take a share.`,
          });
        }
      }

      const mySpare = agent.inventory[resource] - reserveFor(resource, trade);
      const theyWant = reserveFor(resource, theirTrade) - other.inventory[resource];
      const theyNeedIt = theirTrade !== null && (RECIPES[theirTrade].inputs[resource] ?? 0) > 0;
      if (mySpare > 0 && theyWant > 0 && theyNeedIt) {
        const unit = toShilling(listed * (0.94 + rng.next() * 0.16));
        const quantity = Math.min(mySpare, theyWant, Math.floor(other.pounds / unit));
        if (quantity > 0) {
          options.push({
            score: 1,
            action: { type: "negotiate", withAgentId: other.id, side: "sell", resource, quantity, unitPrice: unit },
            thought: `${firstName(other)} needs ${resource} more than they are letting on.`,
          });
        }
      }
    }
  }
  return options;
}

function talkOptions(state: TownState, agent: Agent, rng: Rng): Option[] {
  const present = companions(state, agent);
  if (present.length === 0) return [];
  const spokeLately = agent.recentActions
    .slice(-2)
    .some((entry) => entry.text.includes(" said to ") || entry.text.includes(" spoke to "));
  const other = rng.pick(present);
  const regard = agent.relationships[other.id] ?? 0;
  const base = 0.4 + agent.traits.sociability * 0.6 - (spokeLately ? 0.35 : 0);

  // Strong opinions of an absent neighbour are hard to keep to oneself.
  const absent = state.agents.filter(
    (third) => third.locationId !== agent.locationId && Math.abs(agent.relationships[third.id] ?? 0) >= 14,
  );
  if (absent.length > 0 && regard > -20 && rng.chance(agent.locationId === "tavern" ? 0.6 : 0.3)) {
    const about = rng.pick(absent);
    const fond = (agent.relationships[about.id] ?? 0) > 0;
    return [
      {
        score: base + 0.1,
        action: {
          type: "converse",
          withAgentId: other.id,
          aboutAgentId: about.id,
          tone: fond ? "friendly" : "hostile",
          message: gossip(state, about, fond, rng),
        },
        thought: fond
          ? `Someone ought to say a good word for ${firstName(about)}.`
          : `It is only fair that ${firstName(other)} should know about ${firstName(about)}.`,
      },
    ];
  }

  const quarrel = regard < -12 && rng.chance(0.35 + agent.traits.temper * 0.5);
  const warm = !quarrel && (regard > 5 || rng.chance(agent.traits.sociability));
  return [
    {
      score: base + (quarrel ? 0.15 : 0),
      action: {
        type: "converse",
        withAgentId: other.id,
        tone: quarrel ? "hostile" : warm ? "friendly" : "neutral",
        message: quarrel ? insult(agent, other, rng) : smallTalk(state, agent, other, warm, rng),
      },
      thought: quarrel
        ? `I have held my tongue about ${firstName(other)} for long enough.`
        : warm
          ? `${firstName(other)} is worth keeping on good terms with.`
          : `Civil words cost nothing. ${firstName(other)} may prove useful.`,
    },
  ];
}

function gossip(state: TownState, about: Agent, fond: boolean, rng: Rng): string {
  const name = about.name;
  if (fond) {
    return rng.pick([
      `${name} has never once given me short measure. Remember that when you are buying.`,
      `If ${firstName(about)} offers you terms, take them. You will not get fairer in this town.`,
      `Say what you like, ${firstName(about)} works harder than any two of us.`,
      `I would lend to ${firstName(about)} without a paper. I cannot say that of many.`,
    ]);
  }
  if (about.status === "bankrupt") {
    return rng.pick([
      `The bailiffs have been to see ${name}. I cannot say that I was astonished.`,
      `${firstName(about)} borrowed high and fell the same distance.`,
    ]);
  }
  if (about.debt > about.creditLimit * 0.5) {
    return rng.pick([
      `${name} is in deeper with the bank than anyone will say aloud. Get your money first.`,
      `I would not take ${firstName(about)}’s note for a sack of ashes just now.`,
    ]);
  }
  return rng.pick([
    `Count your change twice when you deal with ${name}.`,
    `${firstName(about)} smiles a great deal for a person with so little to say.`,
    `They tell me ${name} is keeping goods back to push up the price.`,
    `Ask ${firstName(about)} about the last bargain, and watch how quickly the talk turns to weather.`,
  ]);
}

function insult(agent: Agent, other: Agent, rng: Rng): string {
  const lines = [
    `You owe me an apology, ${firstName(other)}, and I have stopped waiting for it.`,
    "I have seen foxes keep a henhouse more honestly.",
    "Stand aside. Some of us came here to work.",
    `Your word and a wet match are worth the same to me, ${firstName(other)}.`,
  ];
  if (other.debt > 20) lines.push("Pay the bank before you lecture me about business.");
  if (agent.traits.temper > 0.7) lines.push("Say that again, louder, so the whole yard may hear what you are.");
  return rng.pick(lines);
}

function smallTalk(state: TownState, agent: Agent, other: Agent, warm: boolean, rng: Rng): string {
  const byRatio = [...RESOURCES].sort(
    (a, b) =>
      state.market[b].price / state.market[b].basePrice - state.market[a].price / state.market[a].basePrice,
  );
  const dear = byRatio[0]!;
  const cheap = byRatio[byRatio.length - 1]!;
  const lines = [
    `Have you seen what they are asking for ${dear}? It was never so in my father’s time.`,
    `${cap(cheap)} is going for next to nothing. Someone will be sorry they made so much of it.`,
    `If you are holding ${dear}, ${firstName(other)}, I should not wait for Friday.`,
  ];
  if (warm) {
    lines.push(
      `You look tired, ${firstName(other)}. Sit down before you fall down.`,
      `We should do business more often. You are the only one here who reads what they sign.`,
      `I will stand you a pint when this lot is sold, and I will not mention it twice.`,
      `Keep your chin up. The water always goes down in the end.`,
    );
  } else {
    lines.push("Good day to you.", "I hear the lock-keeper has raised his voice again, if not his tolls.");
  }
  if (agent.debt > 25) lines.push("The bank sends its compliments every morning. I should prefer that it did not.");
  if (other.status === "bankrupt") {
    return rng.pick([
      `It could have been any of us, ${firstName(other)}. Eat something.`,
      "They cannot keep you from trade for ever. Two days, and you begin again.",
    ]);
  }
  return rng.pick(lines);
}
