/**
 * A deterministic stand-in for the language model.
 *
 * It weighs what is possible right now (work, trade, credit, company) and
 * takes the most attractive option. It has no plan beyond the next step, and
 * its proposals go through the same engine checks as any others.
 */
import { isTavernNight } from "./calendar";
import { carried, findAgent, outputOf, reservationPrice, validateAction } from "./engine";
import { quoteBuy, quoteSell } from "./market";
import { toShilling } from "./money";
import { createRng, type Rng } from "./rng";
import { mattersFor, SOCIAL, type ProposalInput } from "./social";
import {
  RESOURCES,
  type Action,
  type Agent,
  type Decision,
  type LocationId,
  type Resource,
  type TownState,
} from "./types";
import { getLocation, isMerchant, nextStep, practises, RECIPES, RULES } from "./world";

interface Option {
  score: number;
  action: Action;
  thought: string;
  /** An answer to someone who has just spoken to this person. */
  owed?: boolean;
}

const MARKETS: LocationId[] = ["wharf", "exchange"];
const BATCHES = 3;
/** Nights of coal and beer a merchant keeps in hand, for themselves and for the households they supply. */
const MERCHANT_STOCK = 2;
/** The most a merchant buys at once. */
const LOT = 6;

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

/** Merchants have no trade of their own and live by carrying goods to where they are wanted. */
const isDealer = isMerchant;

/**
 * The trade an agent follows, or null for merchants. Nobody may work outside
 * their own trade, so a tradesman keeps to it even in a lean week: the inputs
 * are bought and the work goes on, because that is the only work there is.
 */
function chooseTrade(state: TownState, agent: Agent): Resource | null {
  let best: Resource | null = null;
  let bestValue = -Infinity;
  for (const resource of RESOURCES) {
    if (!practises(agent, resource)) continue;
    const value = margin(state, agent, resource);
    if (value > bestValue) [best, bestValue] = [resource, value];
  }
  return best;
}

function reserveFor(resource: Resource, trade: Resource | null): number {
  // Merchants keep coal and beer in hand for the households that will send for them at night.
  const hearth = (RULES.hearth[resource] ?? 0) * (trade === null ? MERCHANT_STOCK : 2);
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
  const night = isTavernNight(tick);
  const options =
    agent.status === "bankrupt"
      ? idleOptions(state, agent, rng)
      : night
        ? nightOptions(state, agent, rng)
        : listOptions(state, agent, rng);

  let best = options
    .filter((option) => validateAction(state, agent, option.action) === null)
    .map((option) => ({ ...option, score: option.score * (0.8 + rng.next() * 0.4) }))
    .sort((a, b) => b.score - a.score)[0];
  // At night an answer owed comes before any other talk: whoever spoke to me is answered first.
  const owed = night ? options.find((option) => option.owed) : undefined;
  if (owed && best?.action.type === "converse" && best.action.withAgentId !== (owed.action as { withAgentId: string }).withAgentId) {
    best = owed;
  }

  const answer = agent.status === "bankrupt" ? null : answerMatters(state, agent);
  // At night a word is said alongside whatever else is done: an answer to
  // whoever spoke, or a piece of news about someone.
  const speech = night && best && best.action.type !== "converse" ? nightRemark(state, agent, rng) : null;
  const proposal = night && agent.status !== "bankrupt" && !answer ? nightPromise(state, agent) : null;
  if (!best) {
    return { thought: "I can do no more today.", action: { type: "rest" }, answer, proposal, source: "mock" };
  }
  return { thought: best.thought, action: best.action, answer, speech, proposal, source: "mock" };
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
  const options: Option[] = [];

  options.push({
    score: agent.energy < 25 ? 1.6 : 0.12 + (100 - agent.energy) / 260,
    action: { type: "rest" },
    thought: rng.pick([
      "My hands have stopped listening to me. I will sit a while.",
      "Nothing done tired is done well.",
      "An hour’s rest costs less than a day’s mistake.",
    ]),
  });

  // Work
  if (here.produces && practises(agent, here.produces)) {
    const profit = margin(state, agent, here.produces);
    const held = agent.inventory[here.produces];
    if (profit > 0) {
      options.push({
        score: Math.min(1.5, 0.5 + profit / 14) * (held >= 16 ? 0.35 : 1),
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
    // A merchant would rather sell across a table at the Red Lion, where the price does not slide.
    const patient = isDealer(agent) && agent.pounds >= 8 && (atSource || ratio < 0.95);

    if (surplus >= 2 && !patient) {
      const proceeds = quoteSell(market, resource, surplus, here.id, isMerchant(agent));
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
    // Small lots: a large order moves the price against its buyer, and again against its seller.
    if (trade === null && ratio < (atSource ? 1.1 : 0.8) && carried(agent) < 8) {
      const budget = agent.pounds * (0.35 + agent.traits.boldness * 0.35);
      const quantity = largestAffordable(state, resource, LOT, budget, here.id);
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
  // By day there is work to do: most talk waits for the Red Lion.
  options.push(...talkOptions(state, agent, rng).map((o) => ({ ...o, score: o.score - 0.15 })));

  const journey = chooseDestination(state, agent, trade, rng);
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
  rng: Rng,
): { to: LocationId; score: number; thought: string } {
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
        // A merchant asks a fair price and makes it up on the quantity; a tradesman haggles.
        const unit = toShilling(listed * (isDealer(agent) ? 0.98 + rng.next() * 0.06 : 0.94 + rng.next() * 0.16));
        const quantity = Math.min(mySpare, theyWant, Math.floor(other.pounds / unit));
        if (quantity > 0) {
          options.push({
            score: isDealer(agent) ? 1.2 : 1,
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
    .some((entry) => [" said to ", " spoke to ", " answered ", " confronted "].some((words) => entry.text.includes(words)));
  const other = rng.pick(present);
  const regard = agent.relationships[other.id] ?? 0;
  const base = 0.4 + agent.traits.sociability * 0.6 - (spokeLately ? 0.35 : 0);

  // Strong opinions of an absent neighbour are hard to keep to oneself.
  // At the Red Lion of a night they will talk of anyone, even someone across the room.
  const night = isTavernNight(state.tick + 1);
  const absent = state.agents.filter(
    (third) =>
      third.id !== agent.id &&
      third.id !== other.id &&
      (night || third.locationId !== agent.locationId) &&
      Math.abs(agent.relationships[third.id] ?? 0) >= 14,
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
  if (isTavernNight(state.tick + 1) && other.status !== "bankrupt") return taproomTalk(agent, other, warm, rng);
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

// ---------------------------------------------------------------------------
// Night at the Red Lion
// ---------------------------------------------------------------------------

/** Talk of anything but trade, for when there is no news of anyone to pass on. */
function taproomTalk(agent: Agent, other: Agent, warm: boolean, rng: Rng): string {
  const lines = [
    "They say the French have turned everything upside down. I should like to see them try it with our parish clerk.",
    "The parson looked straight at my pew on Sunday. I have done nothing. This year.",
    "They will fence in the common next, and call it an improvement.",
    `Do you ever think what becomes of us, ${firstName(other)}, when the engines can do it all?`,
  ];
  if (warm) lines.push(`You look tired, ${firstName(other)}. Sit down before you fall down.`, "Keep your chin up. The water always goes down in the end.");
  if (agent.debt > 25) lines.push("The bank sends its compliments every morning. I should prefer that it did not.");
  return rng.pick(lines);
}

/** Conversations addressed to `agent` earlier in this tick by someone still in the room. */
function spokenTo(state: TownState, agent: Agent) {
  const tick = state.tick + 1;
  const answered = new Set(
    state.conversations.filter((c) => c.tick === tick && c.speakerId === agent.id).map((c) => c.listenerId),
  );
  return state.conversations.filter(
    (c) =>
      c.tick === tick &&
      c.listenerId === agent.id &&
      !answered.has(c.speakerId) &&
      findAgent(state, c.speakerId)?.locationId === agent.locationId,
  );
}

/** True when the two have an open rivalry, or one thinks very ill of the other. */
function rivalOf(state: TownState, agent: Agent, other: Agent): boolean {
  const bonded = state.bonds.some(
    (b) => b.kind === "rivalry" && ((b.a === agent.id && b.b === other.id) || (b.a === other.id && b.b === agent.id)),
  );
  return bonded || (agent.relationships[other.id] ?? 0) <= RULES.rivalryAt * (2 / 3);
}

/**
 * The night's choices. Nobody works, travels or goes to market: there is
 * talk, face-to-face bargaining, a score to settle, or a pint by the fire.
 * Open matters are answered alongside, and a word is said with most actions.
 */
function nightOptions(state: TownState, agent: Agent, rng: Rng): Option[] {
  const options: Option[] = [];
  const trade = chooseTrade(state, agent);

  options.push({
    score: agent.energy < 25 ? 1.5 : 0.35 + (100 - agent.energy) / 220,
    action: { type: "rest" },
    thought: rng.pick([
      "A pint, a fire and nobody asking me for anything. That will do.",
      "Let them talk. I have earned a seat by the fire.",
      "The best bargain tonight is the one I do not make.",
    ]),
  });

  // Whoever spoke first is answered first, face to face.
  const waiting = spokenTo(state, agent).at(-1);
  if (waiting) {
    const speaker = findAgent(state, waiting.speakerId)!;
    const line = replyTo(state, agent, speaker, waiting.tone, waiting.aboutId, rng);
    options.push({
      score: 1.25 + agent.traits.sociability * 0.2,
      action: { type: "converse", withAgentId: speaker.id, ...line },
      thought: `${firstName(speaker)} spoke to me. Silence would be taken as an answer, and the wrong one.`,
      owed: true,
    });
  }

  // An old score is settled in front of witnesses.
  const present = companions(state, agent);
  const rival = present.find((other) => rivalOf(state, agent, other));
  if (rival) {
    options.push({
      score: 0.55 + agent.traits.temper * 0.9,
      action: { type: "converse", withAgentId: rival.id, tone: "hostile", message: confrontation(agent, rival, rng) },
      thought: `${firstName(rival)} is sitting there as if nothing had happened. Something has.`,
    });
  }

  // Business that could not be done by day can be done across a table.
  options.push(...bargainOptions(state, agent, trade, rng).map((o) => ({ ...o, score: o.score + 0.1 })));

  // And the rest is talk: news, gossip, and the evening's opinions.
  options.push(...talkOptions(state, agent, rng).map((o) => ({ ...o, score: o.score + 0.2 })));
  return options;
}

/** A word said alongside a night's action: an answer owed, or else nothing. Nobody spoken to at the Red Lion is ignored. */
function nightRemark(state: TownState, agent: Agent, rng: Rng): Decision["speech"] {
  const waiting = spokenTo(state, agent).at(-1);
  if (!waiting) return null;
  const speaker = findAgent(state, waiting.speakerId)!;
  return { withAgentId: speaker.id, ...replyTo(state, agent, speaker, waiting.tone, waiting.aboutId, rng) };
}

/**
 * A tradesman whose friend needs their goods, but who has none to spare
 * tonight, gives their word to send one within two days as a gift. Anything to
 * be paid for is bargained over instead, since the friend must agree to a price.
 */
function nightPromise(state: TownState, agent: Agent): ProposalInput | null {
  const trade = chooseTrade(state, agent);
  if (!trade) return null;
  const { fromMe } = mattersFor(state, agent.id);
  if (fromMe.length >= SOCIAL.maxOpenPerProposer) return null;
  const recipe = RECIPES[trade];
  const stocked = RESOURCES.every((r) => agent.inventory[r] >= (recipe.inputs[r] ?? 0));
  const spare = agent.inventory[trade] - reserveFor(trade, trade);
  if (!stocked || spare >= 3) return null;
  for (const other of companions(state, agent)) {
    if (other.status === "bankrupt" || (agent.relationships[other.id] ?? 0) < 15) continue;
    if (fromMe.some((m) => m.toId === other.id)) continue;
    const theirTrade = chooseTrade(state, other);
    if (!theirTrade || (RECIPES[theirTrade].inputs[trade] ?? 0) === 0) continue;
    const short = reserveFor(trade, theirTrade) - other.inventory[trade];
    if (short <= 0) continue;
    return {
      kind: "promise",
      toAgentId: other.id,
      side: "sell",
      resource: trade,
      quantity: 1,
      unitPrice: 0,
      note: "first thing tomorrow, you have my word",
    };
  }
  return null;
}

function replyTo(
  state: TownState,
  agent: Agent,
  speaker: Agent,
  tone: "friendly" | "neutral" | "hostile",
  aboutId: string | null,
  rng: Rng,
): { message: string; tone: "friendly" | "neutral" | "hostile" } {
  const name = firstName(speaker);
  const about = aboutId ? findAgent(state, aboutId) : undefined;
  if (about) {
    // Gossip is answered by whether the listener agrees with it.
    const regard = agent.relationships[about.id] ?? 0;
    const praised = tone === "friendly";
    const agrees = praised ? regard >= -10 : regard <= 10;
    const them = firstName(about);
    if (agrees) {
      return {
        tone: "friendly",
        message: praised
          ? rng.pick([
              `I will drink to that. ${them} has always dealt fairly with me.`,
              `You will hear no argument from me about ${them}, ${name}.`,
            ])
          : rng.pick([
              `Is that so? I had wondered about ${them}. I will count my change.`,
              `You are not the first to tell me so, ${name}. Thank you for it.`,
              `Then I will keep ${them} at arm’s length until I see otherwise.`,
            ]),
      };
    }
    return {
      tone: "neutral",
      message: praised
        ? rng.pick([
            `Fair to you, perhaps. ${them} has never been fair to me.`,
            `You do not know ${them} as I do, ${name}.`,
          ])
        : rng.pick([
            `You have ${them} wrong, ${name}. I have dealt with them, and you have not.`,
            `I will not hear that said of ${them} without saying the opposite.`,
          ]),
    };
  }
  if (tone === "hostile") {
    return agent.traits.temper > 0.55
      ? {
          tone: "hostile",
          message: rng.pick([
            `Say that again, ${name}, and say it outside.`,
            "I have had better manners from a lock-keeper’s dog.",
            `You will be sorry for that before the week is out, ${name}.`,
          ]),
        }
      : {
          tone: "neutral",
          message: rng.pick([
            `Drink your beer, ${name}. It may improve your temper.`,
            "I will not quarrel with you tonight. Ask me again sober.",
          ]),
        };
  }
  if (tone === "friendly") {
    return {
      tone: "friendly",
      message: rng.pick([
        `Your health, ${name}. The next one is mine.`,
        `Kindly said. I shall remember it the next time we deal.`,
        `If the week goes as you say, ${name}, we shall both do well out of it.`,
      ]),
    };
  }
  return {
    tone: "neutral",
    message: rng.pick([
      `Perhaps, ${name}. Ask me again when the price has made up its mind.`,
      "That is one way of seeing it. There are others, and most of them are cheaper.",
    ]),
  };
}

function confrontation(agent: Agent, rival: Agent, rng: Rng): string {
  const name = firstName(rival);
  const lines = [
    `Everyone in this room knows what you did, ${name}. I am only the first to say it to your face.`,
    `Sit somewhere else, ${name}. This is an honest table.`,
    `You have spoken against me all week, ${name}. Speak now, where I can answer.`,
  ];
  if (rival.debt > rival.creditLimit * 0.5) lines.push(`Buy your own beer, ${name}, if the bank will let you.`);
  return rng.pick(lines);
}
