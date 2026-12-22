import { dateLabel, dayOfTick } from "./calendar";
import { netWorth, RESOURCE_LABEL, totalDebt } from "./engine";
import { formatMoney } from "./money";
import { createRng } from "./rng";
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
 * Sets the evening edition from the day's log. Every statement of fact comes
 * from a recorded event or from the closing state, so the paper cannot
 * report something that did not happen.
 */
export function composeGazette(state: TownState): GazetteEdition {
  const day = dayOfTick(state.tick);
  const today = state.events.filter((event) => event.day === day && event.tick > 0);
  const of = (...types: EventType[]) => today.filter((event) => types.includes(event.type));
  const nameOf = (id: string | null) => state.agents.find((agent) => agent.id === id)?.name ?? "A stranger";
  const rng = createRng(state.seed, day, "gazette");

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
  const deals = of("deal").filter((event) => event.data.accepted === true);
  const refused = of("deal").filter((event) => event.data.accepted === false);
  const produced = of("produce");
  const loans = of("loan");
  const repayments = of("repayment");
  const tidings = of("town");
  const rumours = of("rumour");

  const candidates: { weight: number; headline: string; lead: string; key: string }[] = [];

  if (bankruptcies.length > 0) {
    const names = bankruptcies.map((event) => nameOf(event.agentId));
    candidates.push({
      weight: 1000,
      key: "bankruptcy",
      headline: names.length === 1 ? `${names[0]} is ruined` : `${list(names)} are ruined`,
      lead: `${bankruptcies.map((event) => event.summary).join(" ")} The parish will provide for two days, after which trade may be resumed with what the parish gives and nothing more.`,
    });
  }
  if (Math.abs(top.change) >= 0.25) {
    const label = RESOURCE_LABEL[top.resource];
    const percent = Math.round(Math.abs(top.change) * 100);
    const rose = top.change > 0;
    candidates.push({
      weight: 40 + percent,
      key: "price",
      headline: rose
        ? rng.pick([
            `${capital(label)} runs short and the price runs up`,
            `Dear ${label}: up ${percent} in the hundred`,
            `Buyers scramble for the last of the ${label}`,
            `${capital(label)} at ${formatMoney(top.close)}, and none to spare`,
          ])
        : rng.pick([
            `${capital(label)} goes begging`,
            `A glut of ${label} brings the price down`,
            `More ${label} than anyone will buy`,
            `Cheap ${label} pleases some and ruins others`,
          ]),
      lead: `${capital(label)} opened at ${formatMoney(top.open)} and closed at ${formatMoney(top.close)}, ${rose ? "a rise" : "a fall"} of ${percent} parts in the hundred between one bell and the next. ${consequence(top.resource, rose)}`,
    });
  }
  if (rivalries.length > 0) {
    const event = rivalries[0]!;
    candidates.push({
      weight: 58,
      key: "rivalry",
      headline: `Open quarrel between ${nameOf(event.agentId)} and ${nameOf(event.targetId)}`,
      lead: `What was coldness is now enmity. ${event.summary} Those who trade with both are advised to do so on different days.`,
    });
  }
  if (alliances.length > 0) {
    const event = alliances[0]!;
    candidates.push({
      weight: 55,
      key: "alliance",
      headline: `${nameOf(event.agentId)} and ${nameOf(event.targetId)} make common cause`,
      lead: `${event.summary} Their neighbours have remarked on it, and some of their competitors have remarked on it twice.`,
    });
  }
  if (tidings.length > 0) {
    const event = tidings[0]!;
    candidates.push({
      weight: 62,
      key: "town",
      headline: String(event.data.headline),
      lead: `${event.summary} ${top.change === 0 ? "Prices held steady by evening." : `By evening ${RESOURCE_LABEL[top.resource]} stood at ${formatMoney(top.close)}.`}`,
    });
  }
  const bargain = [...deals].sort((a, b) => Number(b.data.total) - Number(a.data.total))[0];
  if (bargain) {
    candidates.push({
      weight: 20 + Number(bargain.data.total),
      key: "bargain",
      headline: rng.pick([
        `${nameOf(bargain.agentId)} and ${nameOf(bargain.targetId)} do business`,
        `A bargain struck at ${LOCATIONS.find((l) => l.id === bargain.locationId)?.name ?? "the Wharf"}`,
      ]),
      lead: `${bargain.summary} No clerk was present and no toll was taken, which is how both parties prefer it.`,
    });
  }
  const loan = [...loans].sort((a, b) => Number(b.data.amount) - Number(a.data.amount))[0];
  if (loan) {
    candidates.push({
      weight: 30 + Number(loan.data.amount) / 2,
      key: "loan",
      headline: `${nameOf(loan.agentId)} goes to the bank`,
      lead: `${loan.summary} The whole debt now stands at ${formatMoney(Number(loan.data.debt))}, and it grows by two parts in the hundred every evening.`,
    });
  }
  const slander = rumours.find((event) => event.data.tone === "hostile");
  if (slander) {
    const about = nameOf(slander.data.aboutId as string);
    candidates.push({
      weight: 24 + rng.int(0, 14),
      key: "slander",
      headline: rng.pick([`Hard words about ${about}`, `${about} is talked of`]),
      lead: `${nameOf(slander.agentId)} was heard to tell ${nameOf(slander.targetId)}: “${slander.data.message}” This paper takes no side, and prints it only because everyone has heard it already.`,
    });
  }
  const busiest = [...LOCATIONS]
    .map((location) => ({ location, count: today.filter((event) => event.locationId === location.id).length }))
    .sort((a, b) => b.count - a.count)[0]!.location;
  candidates.push({
    weight: 10,
    key: "quiet",
    headline: rng.pick(["Steady trade and no broken heads", "An ordinary day, and welcome", "The town minds its business"]),
    lead: `The day passed without calamity. ${busiest.name} saw the most coming and going, ${produced.length} spells of work were completed, and ${deals.length === 0 ? "no private bargains were struck" : `${deals.length} private ${deals.length === 1 ? "bargain was" : "bargains were"} struck`}.`,
  });

  candidates.sort((a, b) => b.weight - a.weight);
  const lead = candidates[0]!;

  const articles: GazetteArticle[] = candidates
    .slice(1)
    .filter((candidate) => candidate.key !== "quiet")
    .slice(0, 2)
    .map((candidate) => ({ heading: candidate.headline, body: candidate.lead }));

  const output = new Map<Resource, number>();
  for (const event of produced) {
    const resource = event.data.resource as Resource;
    output.set(resource, (output.get(resource) ?? 0) + Number(event.data.quantity));
  }
  if (output.size > 0) {
    const units: Record<Resource, string> = {
      coal: "tons of coal",
      iron: "bars of iron",
      cotton: "bolts of cotton",
      beer: "barrels of beer",
    };
    articles.push({
      heading: "The day’s work",
      body: `Bramstead made ${list([...output].map(([resource, quantity]) => `${quantity} ${units[resource]}`))}.${deals[0] ? ` ${deals[0].summary}` : ""}${refused[0] ? ` ${refused[0].summary}` : ""}`,
    });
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
  if (rumours.length > 0) {
    const event = rumours[rumours.length - 1]!;
    notices.push(`Overheard, concerning ${nameOf(event.data.aboutId as string)}: “${event.data.message}”`);
  }
  const pressed = state.agents.filter(
    (agent) => agent.status === "active" && agent.debt > agent.creditLimit * 0.75,
  );
  if (pressed.length > 0) {
    notices.push(`Creditors are said to be watching ${list(pressed.map((agent) => agent.name))} closely.`);
  }
  if (notices.length === 0) notices.push("The Red Lion reminds its patrons that the slate is not a gift.");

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

function consequence(resource: Resource, rose: boolean): string {
  const lines: Record<Resource, [up: string, down: string]> = {
    coal: [
      "The furnaces, the mill engine and every kitchen in the town will feel it.",
      "The forges are glad of it. The colliers are not.",
    ],
    iron: [
      "The mill cannot run its frames without it, and must now pay or stand idle.",
      "Loom frames will be cheap this week, and ironmasters poor company.",
    ],
    cotton: [
      "The brewhouse complains of the price of hop sacks, and the weavers do not complain at all.",
      "The warehouses are full and the weavers are anxious.",
    ],
    beer: [
      "The colliers have made it known that they will not dig dry.",
      "The Red Lion was fuller than its keeper’s purse.",
    ],
  };
  return lines[resource][rose ? 0 : 1];
}
