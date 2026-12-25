import { dateLabel, dayOfTick, isTavernNight } from "./calendar";
import { describeGoods, matterTerms, netWorth, RESOURCE_LABEL, totalDebt } from "./engine";
import { formatMoney } from "./money";
import { bestExchange, spokenMessage as message } from "./digest";
import { createRng, type Rng } from "./rng";
import {
  RESOURCES,
  type EventType,
  type GazetteArticle,
  type GazetteEdition,
  type Resource,
  type TownEvent,
  type TownState,
} from "./types";
import { LOCATIONS } from "./world";

function capital(text: string): string {
  return text[0]!.toUpperCase() + text.slice(1);
}

function list(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * Picks a phrase the last edition did not already print, so the paper does
 * not say the same thing about hop sacks every evening. Falls back to any
 * phrase when all of them were used.
 */
export function freshPick(rng: Rng, options: string[], printed: string): string {
  const unused = options.filter((option) => !printed.includes(option));
  return rng.pick(unused.length > 0 ? unused : options);
}

/** Everything an edition printed, as one string, for `freshPick`. */
export function editionText(edition: GazetteEdition | undefined): string {
  if (!edition) return "";
  return [edition.headline, edition.lead, ...edition.articles.flatMap((a) => [a.heading, a.body]), ...edition.notices].join("\n");
}

interface Candidate {
  weight: number;
  headline: string;
  lead: string;
  key: string;
  /** Events the story is built on, so no other piece repeats them. */
  ids: string[];
}

/**
 * Sets the evening edition from the day's log. Every statement of fact comes
 * from a recorded event or from the closing state, so the paper cannot
 * report something that did not happen.
 *
 * The day has two halves and the paper follows them: the working hours,
 * when goods were made and sold, and the night at the Red Lion, when the
 * town talked, bargained, gave its word or broke it. What happened between
 * people leads over what happened to prices.
 */
export function composeGazette(state: TownState): GazetteEdition {
  const day = dayOfTick(state.tick);
  const today = state.events.filter((event) => event.day === day && event.tick > 0);
  const byDay = today.filter((event) => !isTavernNight(event.tick));
  const atNight = today.filter((event) => isTavernNight(event.tick));
  const of = (...types: EventType[]) => today.filter((event) => types.includes(event.type));
  const nameOf = (id: string | null | undefined) => state.agents.find((agent) => agent.id === id)?.name ?? "A stranger";
  const rng = createRng(state.seed, day, "gazette");
  const printed = editionText(state.gazettes.at(-1));
  const pick = (options: string[]) => freshPick(rng, options, printed);

  const prices = RESOURCES.map((resource) => ({
    resource,
    open: state.market[resource].dayOpenPrice,
    close: state.market[resource].price,
  }));
  const moves = prices
    .map((p) => ({ ...p, change: p.close / p.open - 1 }))
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  const top = moves[0]!;

  const bankruptcies = of("bankruptcy");
  const alliances = of("alliance");
  const rivalries = of("rivalry");
  const confrontations = of("talk").filter((event) => event.data.confront === true);
  const broken = of("matter").filter((event) => event.data.outcome === "broken");
  const pacts = of("deal").filter((event) => event.data.outcome === "kept" || event.data.outcome === "accepted");
  const handshakes = of("deal").filter((event) => event.data.accepted === true && !event.data.outcome);
  const refused = of("deal").filter((event) => event.data.accepted === false);
  const promises = of("matter").filter((event) => event.data.outcome === "opened" && event.data.kind === "promise");
  const produced = of("produce");
  const loans = of("loan");
  const repayments = of("repayment");
  const tidings = of("town");
  const rumours = of("rumour");
  const exchange = bestExchange(atNight);

  const candidates: Candidate[] = [];

  if (bankruptcies.length > 0) {
    const names = bankruptcies.map((event) => nameOf(event.agentId));
    candidates.push({
      weight: 1000,
      key: "bankruptcy",
      ids: bankruptcies.map((event) => event.id),
      headline: names.length === 1 ? `${names[0]} is ruined` : `${list(names)} are ruined`,
      lead: `${bankruptcies.map((event) => event.summary).join(" ")} The parish will provide for two days, after which trade may be resumed with what the parish gives and nothing more.`,
    });
  }
  if (rivalries.length > 0) {
    const event = rivalries[0]!;
    const words = confrontations.find(
      (c) => [c.agentId, c.targetId].includes(event.agentId) && [c.agentId, c.targetId].includes(event.targetId),
    );
    candidates.push({
      weight: 92,
      key: "rivalry",
      ids: [event.id, ...(words ? [words.id] : [])],
      headline: pick([
        `Open quarrel between ${nameOf(event.agentId)} and ${nameOf(event.targetId)}`,
        `${nameOf(event.agentId)} and ${nameOf(event.targetId)} are at daggers drawn`,
        `No love lost between ${nameOf(event.agentId)} and ${nameOf(event.targetId)}`,
      ]),
      lead: `What was coldness is now enmity. ${event.summary}${words ? ` ${words.summary}` : ""} ${pick([
        "Those who trade with both are advised to do so on different days.",
        "The Red Lion has put them at opposite ends of the room.",
        "Neither has yet said what began it, and both have said a great deal about how it will end.",
      ])}`,
    });
  }
  if (confrontations.length > 0) {
    const event = confrontations[confrontations.length - 1]!;
    const answer = atNight.find(
      (e) => e.seq > event.seq && e.tick === event.tick && e.agentId === event.targetId && e.targetId === event.agentId && message(e),
    );
    candidates.push({
      weight: 86,
      key: "confrontation",
      ids: [event.id, ...(answer ? [answer.id] : [])],
      headline: pick([
        `${nameOf(event.agentId)} has it out with ${nameOf(event.targetId)}`,
        `Hard words at the Red Lion`,
        `${nameOf(event.agentId)} speaks plainly to ${nameOf(event.targetId)}, and the whole room hears`,
      ]),
      lead: `Before a full taproom ${nameOf(event.agentId)} told ${nameOf(event.targetId)}: “${message(event)}”${
        answer ? ` ${nameOf(answer.agentId)} answered: “${message(answer)}”` : ` ${nameOf(event.targetId)} made no answer that this paper can print.`
      } ${pick([
        "The room went quiet, and then very loud.",
        "The keeper moved the pewter out of reach.",
        "Those present have since given four different accounts of it, all of them agreeing on the words.",
      ])}`,
    });
  }
  if (broken.length > 0) {
    const event = broken[0]!;
    candidates.push({
      weight: 82,
      key: "broken",
      ids: [event.id],
      headline: pick([
        `${nameOf(event.agentId)} breaks faith with ${nameOf(event.targetId)}`,
        `A promise to ${nameOf(event.targetId)} comes to nothing`,
        `${nameOf(event.agentId)}’s word found wanting`,
      ]),
      lead: `${event.summary} ${pick([
        "It will be remembered at the Red Lion, where such things are kept longer than the slate.",
        "In a town this size a broken word travels faster than a narrowboat.",
        `${nameOf(event.targetId)} is not expected to ask twice.`,
      ])}`,
    });
  }
  if (alliances.length > 0) {
    const event = alliances[0]!;
    candidates.push({
      weight: 74,
      key: "alliance",
      ids: [event.id],
      headline: pick([
        `${nameOf(event.agentId)} and ${nameOf(event.targetId)} make common cause`,
        `${nameOf(event.agentId)} and ${nameOf(event.targetId)}, firm friends`,
        `A new understanding between ${nameOf(event.agentId)} and ${nameOf(event.targetId)}`,
      ]),
      lead: `${event.summary} ${pick([
        "Their neighbours have remarked on it, and some of their competitors have remarked on it twice.",
        "They were seen at the same table at the Red Lion, which in Bramstead amounts to a contract.",
        "Whoever deals with one may now take it that the other will hear of it.",
      ])}`,
    });
  }
  if (tidings.length > 0) {
    const event = tidings[0]!;
    candidates.push({
      weight: 62,
      key: "town",
      ids: [event.id],
      headline: String(event.data.headline),
      lead: `${event.summary} ${top.change === 0 ? "Prices held steady by evening." : `By evening ${RESOURCE_LABEL[top.resource]} stood at ${formatMoney(top.close)}.`}`,
    });
  }
  const pact = [...pacts].sort((a, b) => Number(b.data.total) - Number(a.data.total))[0];
  if (pact) {
    const kept = pact.data.outcome === "kept";
    candidates.push({
      weight: 52 + Number(pact.data.total) / 3,
      key: "pact",
      ids: [pact.id],
      headline: kept
        ? pick([`${nameOf(pact.agentId)} keeps faith with ${nameOf(pact.targetId)}`, `A promise kept, and to the day`])
        : pick([`${nameOf(pact.agentId)} and ${nameOf(pact.targetId)} settle terms`, `An offer taken up`]),
      lead: `${pact.summary} ${pick(
        kept
          ? ["In a week of sharp dealing, it is worth recording that somebody did what they said.", "The goods came as promised, which is rarer than it ought to be."]
          : ["The matter had been left open overnight; it is now closed, to the satisfaction of both.", "No clerk was present and no toll was taken, which is how both parties prefer it."],
      )}`,
    });
  }
  if (Math.abs(top.change) >= 0.25) {
    const label = RESOURCE_LABEL[top.resource];
    const percent = Math.round(Math.abs(top.change) * 100);
    const rose = top.change > 0;
    candidates.push({
      weight: 30 + percent / 2,
      key: "price",
      ids: [],
      headline: rose
        ? pick([
            `${capital(label)} runs short and the price runs up`,
            `Dear ${label}: up ${percent} in the hundred`,
            `Buyers scramble for the last of the ${label}`,
            `${capital(label)} at ${formatMoney(top.close)}, and none to spare`,
          ])
        : pick([
            `${capital(label)} goes begging`,
            `A glut of ${label} brings the price down`,
            `More ${label} than anyone will buy`,
            `Cheap ${label} pleases some and ruins others`,
          ]),
      lead: `${capital(label)} opened at ${formatMoney(top.open)} and closed at ${formatMoney(top.close)}, ${rose ? "a rise" : "a fall"} of ${percent} parts in the hundred between one bell and the next. ${pick(consequences(top.resource, rose))}`,
    });
  }
  const handshake = [...handshakes].sort(
    (a, b) => Number(b.data.total) + (isTavernNight(b.tick) ? 10 : 0) - Number(a.data.total) - (isTavernNight(a.tick) ? 10 : 0),
  )[0];
  if (handshake) {
    const night = isTavernNight(handshake.tick);
    candidates.push({
      weight: 20 + Number(handshake.data.total) + (night ? 10 : 0),
      key: "bargain",
      ids: [handshake.id],
      headline: night
        ? pick([`A bargain over the Red Lion’s tables`, `${nameOf(handshake.agentId)} and ${nameOf(handshake.targetId)} shake on it`])
        : pick([
            `${nameOf(handshake.agentId)} and ${nameOf(handshake.targetId)} do business`,
            `A bargain struck at ${LOCATIONS.find((l) => l.id === handshake.locationId)?.name ?? "the Wharf"}`,
          ]),
      lead: `${handshake.summary} ${pick(["No clerk was present and no toll was taken, which is how both parties prefer it.", "Both declare themselves satisfied, which means one of them is mistaken."])}`,
    });
  }
  const loan = [...loans].sort((a, b) => Number(b.data.amount) - Number(a.data.amount))[0];
  if (loan) {
    candidates.push({
      weight: 30 + Number(loan.data.amount) / 2,
      key: "loan",
      ids: [loan.id],
      headline: pick([`${nameOf(loan.agentId)} goes to the bank`, `${nameOf(loan.agentId)} signs the bank’s ledger`]),
      lead: `${loan.summary} The whole debt now stands at ${formatMoney(Number(loan.data.debt))}, and it grows by two parts in the hundred every evening.`,
    });
  }
  const slander = rumours.find((event) => event.data.tone === "hostile");
  if (slander) {
    const about = nameOf(slander.data.aboutId as string);
    candidates.push({
      weight: 34 + rng.int(0, 10),
      key: "slander",
      ids: [slander.id],
      headline: pick([`Hard words about ${about}`, `${about} is talked of`, `What is said of ${about}`]),
      lead: `${nameOf(slander.agentId)} was heard to tell ${nameOf(slander.targetId)}: “${message(slander)}” This paper takes no side, and prints it only because everyone has heard it already.`,
    });
  }
  candidates.push({
    weight: 10,
    key: "quiet",
    ids: [],
    headline: pick(["Steady trade and no broken heads", "An ordinary day, and welcome", "The town minds its business"]),
    lead: `The day passed without calamity. ${produced.length} spells of work were completed, ${
      handshakes.length + pacts.length === 0 ? "no private bargains were struck" : `${handshakes.length + pacts.length} private ${handshakes.length + pacts.length === 1 ? "bargain was" : "bargains were"} struck`
    }, and the Red Lion closed its doors without incident.`,
  });

  candidates.sort((a, b) => b.weight - a.weight);
  const lead = candidates[0]!;
  const used = new Set(lead.ids);
  const fresh = (event: TownEvent | undefined) => event !== undefined && !used.has(event.id);
  const take = (event: TownEvent) => {
    used.add(event.id);
    return event.summary;
  };

  const articles: GazetteArticle[] = [];

  // The working day: what was made, who made it, and what the market did.
  const makers = new Map<Resource, Map<string, number>>();
  for (const event of produced) {
    const resource = event.data.resource as Resource;
    const byMaker = makers.get(resource) ?? new Map<string, number>();
    byMaker.set(nameOf(event.agentId), (byMaker.get(nameOf(event.agentId)) ?? 0) + Number(event.data.quantity));
    makers.set(resource, byMaker);
  }
  const dayLines: string[] = [];
  if (makers.size > 0) {
    const works = [...makers].map(([resource, byMaker]) => {
      const total = [...byMaker.values()].reduce((sum, n) => sum + n, 0);
      const hands = [...byMaker].map(([name, n]) => (byMaker.size > 1 ? `${name} ${n}` : name));
      return `${describeGoods(resource, total)} (${list(hands)})`;
    });
    dayLines.push(`Bramstead made ${list(works)}.`);
  } else {
    dayLines.push("No work was done at any of the works.");
  }
  const second = lead.key === "price" ? moves[1] : top;
  if (second && Math.abs(second.change) >= 0.1) {
    const rose = second.change > 0;
    dayLines.push(
      `${capital(RESOURCE_LABEL[second.resource])} ${rose ? "rose" : "fell"} from ${formatMoney(second.open)} to ${formatMoney(second.close)}.${
        lead.key === "price" ? "" : ` ${pick(consequences(second.resource, rose))}`
      }`,
    );
  }
  const sale = byDay
    .filter((event) => event.type === "trade")
    .sort((a, b) => Number(b.data.total) - Number(a.data.total))[0];
  if (fresh(sale)) dayLines.push(`The largest order at the market: ${take(sale!)}`);
  const dayDeal = byDay.filter((event) => event.type === "deal" && event.data.accepted === true).find(fresh);
  if (dayDeal) dayLines.push(take(dayDeal));
  articles.push({
    heading: pick(["The day’s work", "At the works and the wharf", "By daylight", "Between the bells"]),
    body: dayLines.join(" "),
    section: "day",
  });

  // The night: who came, what was settled, what broke, and the best words said.
  const present = state.agents.filter((agent) => agent.locationId === "tavern").length;
  if (atNight.length > 0) {
    const nightLines: string[] = [];
    const abed = state.agents.filter((agent) => agent.locationId !== "tavern").map((agent) => agent.name);
    nightLines.push(
      `${present} of the town’s ${state.agents.length} spent the evening at the Red Lion${
        abed.length > 0 && abed.length <= 3 ? `; ${list(abed)} ${abed.length === 1 ? "was" : "were"} too worn out to come` : ""
      }.`,
    );
    const settled = [
      ...atNight.filter((e) => e.type === "matter" && ["broken", "opened", "refused", "countered", "released"].includes(String(e.data.outcome))),
      ...atNight.filter((e) => e.type === "deal" && e.data.accepted === true),
      ...atNight.filter((e) => e.type === "talk" && e.data.confront === true),
      ...atNight.filter((e) => e.type === "alliance" || e.type === "rivalry"),
    ]
      .filter(fresh)
      .sort((a, b) => nightWeight(b) - nightWeight(a))
      .slice(0, 3)
      .sort((a, b) => a.seq - b.seq);
    for (const event of settled) nightLines.push(take(event));
    if (exchange && fresh(exchange.first) && fresh(exchange.answer)) {
      used.add(exchange.first.id);
      used.add(exchange.answer.id);
      nightLines.push(
        `${pick(["The exchange of the evening", "The best of the talk", "Overheard across the taproom"])}: ${nameOf(exchange.first.agentId)} to ${nameOf(exchange.first.targetId)}, “${message(exchange.first)}”; and ${nameOf(exchange.answer.agentId)}, in answer, “${message(exchange.answer)}”`,
      );
    }
    if (nightLines.length === 1) nightLines.push(pick(["Nothing was settled and nothing was broken, which is itself a kind of news.", "The talk was of prices and the weather, and the beer was of the usual strength."]));
    articles.push({
      heading: pick(["Tonight at the Red Lion", "After the bell, at the Red Lion", "Over the taproom tables"]),
      body: nightLines.join(" "),
      section: "night",
    });
  }

  // One further piece, if the day had more to tell.
  const extra = candidates.slice(1).find((candidate) => candidate.key !== "quiet" && candidate.ids.every((id) => !used.has(id)));
  if (extra) {
    extra.ids.forEach((id) => used.add(id));
    articles.push({ heading: extra.headline, body: extra.lead });
  }

  const lent = loans.reduce((sum, event) => sum + Number(event.data.amount ?? 0), 0);
  const repaid = repayments.reduce((sum, event) => sum + Number(event.data.amount ?? 0), 0);
  const richest = [...state.agents].sort((a, b) => netWorth(b, state) - netWorth(a, state))[0]!;
  articles.push({
    heading: "At the bank",
    body: `${lent > 0 ? `The bank lent ${formatMoney(lent)}` : "The bank made no new loans"} and ${repaid > 0 ? `took ${formatMoney(repaid)} in repayment` : "was repaid nothing"}. The town now owes ${formatMoney(totalDebt(state))} in all, against a treasury of ${formatMoney(state.treasury)}. ${richest.name} is reckoned the wealthiest person in Bramstead at ${formatMoney(netWorth(richest, state))}.`,
  });

  const notices: string[] = [];
  for (const event of of("discharge")) notices.push(event.summary);
  const overheard = [...rumours].reverse().find(fresh);
  if (overheard) {
    notices.push(`Overheard, concerning ${nameOf(overheard.data.aboutId as string)}: “${message(overheard)}”`);
  }
  for (const matter of (state.matters ?? []).filter((m) => m.kind === "promise").slice(0, 2)) {
    notices.push(`${nameOf(matter.fromId)} stands pledged to deliver ${matterTerms(matter)} to ${nameOf(matter.toId)} by ${dateLabel(dayOfTick(matter.expiresTick)).split(",")[0]}.`);
  }
  if (promises.length > 0 && notices.length < 3 && !(state.matters ?? []).some((m) => m.kind === "promise")) {
    notices.push(`${promises.length} ${promises.length === 1 ? "promise was" : "promises were"} given today, and already kept or let go.`);
  }
  if (refused.length > 0 && notices.length < 4) {
    notices.push(`${refused.length} ${refused.length === 1 ? "offer was" : "offers were"} turned down to the offerer’s face.`);
  }
  const pressed = state.agents.filter((agent) => agent.status === "active" && agent.debt > agent.creditLimit * 0.75);
  if (pressed.length > 0) {
    notices.push(`Creditors are said to be watching ${list(pressed.map((agent) => agent.name))} closely.`);
  }
  if (notices.length === 0) {
    notices.push(pick(["The Red Lion reminds its patrons that the slate is not a gift.", "The lock-keeper begs boatmen to close the gates behind them.", "Lost: one pewter tankard, believed borrowed."]));
  }

  return {
    day,
    tick: state.tick,
    dateLabel: dateLabel(day),
    headline: lead.headline,
    lead: lead.lead,
    articles,
    prices,
    notices,
  };
}

/** How much a night's event is worth telling: broken word and open quarrels first. */
function nightWeight(event: TownEvent): number {
  if (event.type === "rivalry") return 90;
  if (event.type === "talk" && event.data.confront === true) return 85;
  if (event.data.outcome === "broken") return 80;
  if (event.type === "alliance") return 70;
  if (event.data.outcome === "kept" || event.data.outcome === "accepted") return 60;
  if (event.data.outcome === "opened") return 50;
  if (event.type === "deal") return 40 + Number(event.data.total ?? 0) / 4;
  return 30;
}

/** What a sharp move in a good's price means for the rest of the town. Several of each, so the paper can vary them. */
export function consequences(resource: Resource, rose: boolean): string[] {
  const lines: Record<Resource, [up: string[], down: string[]]> = {
    coal: [
      [
        "The furnaces, the mill engine and every kitchen in the town will feel it.",
        "The ironworks will pass the cost on, and the mill will pass it on again.",
        "Householders are burning their chairs, or say they will.",
      ],
      [
        "The forges are glad of it. The colliers are not.",
        "Cheap fires for everyone except those who dig them.",
        "The ironmasters have ordered ahead while it lasts.",
      ],
    ],
    iron: [
      [
        "The mill cannot run its frames without it, and must now pay or stand idle.",
        "Loom repairs will wait, and the weavers will hear about it.",
        "The engine-wrights are suddenly very popular.",
      ],
      [
        "Loom frames will be cheap this week, and ironmasters poor company.",
        "The mill has never had its machinery mended so cheaply.",
        "The furnaces are working for less than the coal that feeds them.",
      ],
    ],
    cotton: [
      [
        "The brewhouse complains of the price of hop sacks, and the weavers do not complain at all.",
        "The factor has been seen smiling, which is unusual.",
        "Every bolt that leaves the mill now leaves by the front door.",
      ],
      [
        "The warehouses are full and the weavers are anxious.",
        "Liverpool is not buying, and the mill knows it.",
        "The Red Lion may at least have its sacks cheap.",
      ],
    ],
    beer: [
      [
        "The colliers have made it known that they will not dig dry.",
        "The pit will feel it first, and the coal price soon after.",
        "The Red Lion’s slate grows longer by the hour.",
      ],
      [
        "The Red Lion was fuller than its keeper’s purse.",
        "The colliers drink well tonight, and the brewhouse counts the cost.",
        "Ale is cheaper than water this week, and safer.",
      ],
    ],
  };
  return lines[resource][rose ? 0 : 1];
}
