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
      weight: 100,
      key: "bankruptcy",
      headline: names.length === 1 ? `${names[0]} is ruined` : `${list(names)} are ruined`,
      lead: `${bankruptcies.map((event) => event.summary).join(" ")} The parish will provide for two days, after which trade may be resumed with what the parish gives and nothing more.`,
    });
  }
  if (Math.abs(top.change) >= 0.2) {
    const label = RESOURCE_LABEL[top.resource];
    const percent = Math.round(Math.abs(top.change) * 100);
    const rose = top.change > 0;
    candidates.push({
      weight: 40 + percent,
      key: "price",
      headline: rose
        ? rng.pick([`${capital(label)} runs short and the price runs up`, `Dear ${label}: up ${percent} in the hundred`])
        : rng.pick([`${capital(label)} goes begging`, `A glut of ${label} brings the price down`]),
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
      weight: 35,
      key: "town",
      headline: "News from abroad unsettles the market",
      lead: `${event.summary} ${top.change === 0 ? "Prices held steady by evening." : `By evening ${RESOURCE_LABEL[top.resource]} stood at ${formatMoney(top.close)}.`}`,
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
      heading: "The day's work",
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
      "The Red Lion was fuller than its keeper's purse.",
    ],
  };
  return lines[resource][rose ? 0 : 1];
}
