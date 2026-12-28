"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { figuresOf, RECORDED, type FindingsSource } from "@/lib/findings";
import { EXPERIMENT_PAUSED } from "@/lib/pause";
import { dateLabel, dayOfTick, phaseOfTick } from "@/lib/sim/calendar";
import { formatMoney } from "@/lib/sim/money";
import { RESOURCES } from "@/lib/sim/types";
import { AgentPortrait } from "../AgentPortrait";
import { GoodGlyph } from "../glyphs";
import { useTown } from "../TownProvider";

type Figures = ReturnType<typeof figuresOf>;

/**
 * What the experiment showed. Headline figures follow the town's own state, so
 * they match the tick it was paused at. Anecdotes, samples and anything else that
 * belongs to one moment are fixed, and say which day or tick they come from.
 */
export function Findings() {
  const { snapshot, source } = useTown();
  // The demo is a scripted stand-in: never report on it as if it were the experiment.
  const town: FindingsSource = source.kind === "live" ? snapshot.state : RECORDED;
  const figures = figuresOf(town);
  const { tick } = figures;
  const [richest, second] = figures.byWorth;

  return (
    <section id="findings" aria-labelledby="findings-heading" className="scroll-mt-4 border-t-2 border-brass bg-slate">
      <div className="mx-auto max-w-[90rem] px-4 py-14 md:px-8 md:py-20">
        <h2 id="findings-heading" className="font-serif text-5xl leading-none md:text-7xl">
          Findings from the Experiment
        </h2>
        <p className="mt-6 max-w-[56ch] font-serif text-xl leading-relaxed text-pretty">
          The experiment began on 22 December 2026. {figures.completeDays} full days have passed in the town since Monday,
          1st March 1790. Ten AI agents were given trades, purses and tempers, and no instructions about what to want. This
          is what the record shows.
        </p>
        <p className="mt-3 max-w-[68ch] text-sm text-ash">
          Headline figures are read from {source.kind === "live" ? "the town’s last recorded state" : "a saved copy of the town"}:
          tick {tick}, {phaseOfTick(tick).toLowerCase()} of {dateLabel(dayOfTick(tick))}. Anything tied to an earlier moment
          names its day or tick.
        </p>

        <dl className="mt-8 grid grid-cols-2 gap-px border border-seam bg-seam lg:grid-cols-4">
          <Headline label="Coin held by the ten" value={formatMoney(figures.cash)} note={`${formatMoney(figures.openingCash)} at the opening`} />
          <Headline label="Town treasury" value={formatMoney(figures.treasury)} note={`${formatMoney(figures.openingTreasury)} at the opening`} />
          <Headline
            label="Bankruptcies"
            value={figures.bankruptcies === 0 ? "None" : String(figures.bankruptcies)}
            note={`${formatMoney(figures.debt)} still owed, ${formatMoney(figures.openingDebt)} at the opening`}
          />
          <Headline
            label="Lasting bonds"
            value={`${count(figures.alliances.length, "alliance")}`}
            note={`and ${count(figures.rivalries.length, "rivalry", "rivalries")}`}
          />
        </dl>

        <Finding title="Wealth gathered at the mill">
          <Columns>
            <Prose>
              <p>
                Martha Pellbrook owns the cotton mill and Abigail Stokes weaves in it. Between them they hold{" "}
                {formatMoney(figures.millCash)}, or {(figures.millShare * 100).toFixed(1)}% of all the coin in private hands.
              </p>
              <p>
                Coin is not the whole of a fortune. Count goods at market prices and take off debts, and{" "}
                {richest!.agent.name} comes first at {formatMoney(richest!.worth)}, ahead of {second!.agent.name} at{" "}
                {formatMoney(second!.worth)}.
              </p>
              <p>
                Buying and selling proved harder than making. At tick 176 all three merchants, Edmund Fairleigh, Eliza Marlowe
                and Tobias Grindley, held less coin than they began with.
              </p>
              <p>
                Silas Crowther, the hot-tempered ironmaster, opened £34 in debt and owed £76 12s by tick 166. He repaid £60 at
                the next tick and the last £16 19s on day 43.
              </p>
            </Prose>
            <Fortunes figures={figures} />
          </Columns>
          <div className="mt-10 border-y border-seam py-5">
            <p className="text-sm text-ash">Made in the first 44 days, added up from the daily Gazettes</p>
            <ul className="mt-3 grid grid-cols-2 gap-4 lg:grid-cols-4">
              {(
                [
                  ["coal", 937, "tons of coal"],
                  ["cotton", 555, "bolts of cotton"],
                  ["iron", 514, "bars of iron"],
                  ["beer", 420, "barrels of beer"],
                ] as const
              ).map(([resource, made, unit]) => (
                <li key={resource} className="flex items-center gap-3">
                  <GoodGlyph resource={resource} className="size-8 shrink-0 text-brass" />
                  <span>
                    <span className="block font-mono text-2xl leading-tight">{made}</span>
                    <span className="block text-sm text-ash">{unit}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Finding>

        <Finding title="Prices could turn in a single day">
          <Columns>
            <ol className="divide-y divide-seam border-y border-seam">
              <Moment when="Day 10" title="The Navy Board sends for iron">
                Iron rose from £3 19s to £5 3s between one bell and the next.
              </Moment>
              <Moment when="Day 24" title="A hard frost">
                Every household burned twice its usual coal, and by evening it cost £2 4s a ton.
              </Moment>
              <Moment when="Day 28" title="Iron falls by half">
                It opened at £3 14s and closed at £1 17s.
              </Moment>
              <Moment when="Day 44" title="The navvies are paid off">
                Canal men drank the Red Lion nearly dry. The town was left with 7 barrels, against a usual 44.
              </Moment>
            </ol>
            <Prices town={town} />
          </Columns>
        </Finding>

        <Finding title="The ledger kept them honest">
          <Columns>
            <Prose>
              <p>
                A language model can say anything. In Bramstead it can only propose. Each tick, every agent puts forward one
                action, and a deterministic rule engine checks it against the state of the town. The engine applies it or
                refuses it. The model never changes a balance, a store of goods or a position itself.
              </p>
              <p>
                So talk could be wrong while the books stayed right. On the evening of day 44 Eliza Marlowe called Martha
                Pellbrook “the richest soul in Bramstead”. That day’s Gazette, set from the ledger, put Abigail Stokes first at
                £349 1s.
              </p>
            </Prose>
            <div>
              <p className="text-sm text-ash">Three proposals the engine would not allow</p>
              <ol className="mt-2 divide-y divide-seam border-y border-seam">
                <Moment when="Day 40" title="Coal that was not there">
                  Nathaniel Birch offered Reuben Hartshorne 10 tons for £14 10s. He did not have the goods to deliver, and the
                  bargain failed.
                </Moment>
                <Moment when="Day 43" title="No room on the shelves">
                  Reuben Hartshorne was turned back because his stores were already full.
                </Moment>
                <Moment when="Day 44" title="The wrong counter">
                  Hannah Winterbourne was turned back because nobody buys cotton where she stood.
                </Moment>
              </ol>
            </div>
          </Columns>
        </Finding>

        <Finding title="Memory made neighbours of them, but it needed a tavern">
          <Columns>
            <ol className="divide-y divide-seam border-y border-seam">
              <Moment when="At first" title="All business">
                The agents minded the economy, and their exchanges seldom came to anything. From 23 December they could speak
                while they worked.
              </Moment>
              <Moment when="25 December" title="Memory, purpose and a night at the Red Lion">
                They gained memories lasting several days, purposes of their own, and offers and promises that stayed open.
                Trades came to depend on one another and evenings moved to the tavern. It was not enough: they still talked
                almost entirely of prices, stocks and deliveries.
              </Moment>
              <Moment when="26 December" title="Something to talk about">
                The tavern gained gossip, grievances, rivalries and subjects besides trade, all drawn from recorded events and
                memories. After that, feuds and friendships became much easier to see.
              </Moment>
            </ol>
            <Talk />
          </Columns>
        </Finding>

        <Finding title="A feud, a friendship and a cleared name">
          <div className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-2">
            <Feud />
            <div>
              <ul className="divide-y divide-seam border-y border-seam">
                <Character id="hannah-winterbourne" name="Hannah Winterbourne" trade="Tavern keeper">
                  The warmest heart in the ledger. At tick 176 her regard stood at 99 out of 100 for Tobias Grindley and 92 for
                  Nathaniel Birch. When Tobias told her on day 42 that Silas had been pressing Nathaniel in public, she called
                  it bullying.
                </Character>
                <Character id="silas-crowther" name="Silas Crowther" trade="Ironmaster">
                  By day 43 word of him had changed too. Hannah had heard him softening his tone to Nathaniel, on the same day
                  he cleared his debt.
                </Character>
                <Character id="reuben-hartshorne" name="Reuben Hartshorne" trade="Engine-wright">
                  On day 44 he and Eliza Marlowe turned from Martha’s wealth to the children working in pits and mills. “An
                  engine-wright would rather see frames make work than take it from young hands,” he told her.
                </Character>
              </ul>
              <Bonds figures={figures} />
            </div>
          </div>
        </Finding>

        <div className="mt-14 flex flex-wrap items-center gap-x-8 gap-y-4 border-t border-seam pt-8">
          <Link
            href="/live"
            className="inline-block rounded-sm border border-brass px-6 py-3 text-base font-semibold text-ember hover:bg-lift"
          >
            {EXPERIMENT_PAUSED ? "Explore the town as it stands" : "Watch the town"}
          </Link>
          <Link href="/gazette" className="font-semibold text-ember underline underline-offset-4 hover:text-linen">
            Read the Gazettes
          </Link>
        </div>
      </div>
    </section>
  );
}

function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function Headline({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="bg-night px-4 py-4 md:px-6 md:py-5">
      <dt className="text-sm text-ash">{label}</dt>
      <dd>
        <span className="mt-1 block font-serif text-2xl leading-tight sm:text-4xl">{value}</span>
        <span className="mt-1 block text-sm text-ash">{note}</span>
      </dd>
    </div>
  );
}

function Finding({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-14 md:mt-20">
      <h3 className="mb-6 max-w-[24ch] font-serif text-3xl leading-tight md:text-4xl">{title}</h3>
      {children}
    </section>
  );
}

function Columns({ children }: { children: ReactNode }) {
  return <div className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-2">{children}</div>;
}

function Prose({ children }: { children: ReactNode }) {
  return <div className="max-w-[60ch] space-y-4 font-serif text-lg leading-relaxed text-pretty">{children}</div>;
}

function Moment({ when, title, children }: { when: string; title: string; children: ReactNode }) {
  return (
    <li className="grid gap-x-4 gap-y-1 py-4 sm:grid-cols-[7rem_minmax(0,1fr)]">
      <span className="pt-0.5 text-sm text-brass">{when}</span>
      <div>
        <h4 className="font-serif text-xl leading-tight">{title}</h4>
        <p className="mt-1 max-w-[56ch] text-base">{children}</p>
      </div>
    </li>
  );
}

/** Everyone's coin now, with a mark where they began. */
function Fortunes({ figures }: { figures: Figures }) {
  const most = Math.max(1, ...figures.people.flatMap((person) => [person.cash, person.opening]));
  const at = (pounds: number) => `${Math.max(0, pounds / most) * 100}%`;
  return (
    <figure>
      <table className="w-full text-left text-sm">
        <caption className="mb-2 text-left text-sm text-ash">
          Coin in hand at tick {figures.tick}.{" "}
          <span className="hidden sm:inline">The pale line marks what each began with.</span>
          <span className="sm:hidden">What each began with comes first.</span>
        </caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Chart</th>
            <th scope="col">At the opening</th>
            <th scope="col">At tick {figures.tick}</th>
          </tr>
        </thead>
        <tbody>
          {figures.people.map(({ agent, opening, cash }) => (
            <tr key={agent.id} className="border-t border-seam/60">
              <th scope="row" className="py-1.5 pr-3 font-normal">
                <span className="flex items-center gap-2.5">
                  <AgentPortrait agent={agent} size="md" />
                  <span>
                    <span className="block leading-tight">{agent.name}</span>
                    <span className="block text-xs text-ash">{agent.profession}</span>
                  </span>
                </span>
              </th>
              <td aria-hidden="true" className="hidden w-[45%] sm:table-cell">
                <div className="relative h-4">
                  <div className={`h-full ${cash >= opening ? "bg-brass" : "bg-rust"}`} style={{ width: at(cash) }} />
                  <div className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-linen" style={{ left: at(opening) }} />
                </div>
              </td>
              <td className="py-1.5 pl-3 text-right font-mono whitespace-nowrap text-ash sm:hidden">{formatMoney(opening)}</td>
              <td className="py-1.5 pl-3 text-right font-mono whitespace-nowrap">
                <span aria-hidden="true" className="text-ash sm:hidden">
                  →{" "}
                </span>
                {formatMoney(cash)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function Prices({ town }: { town: FindingsSource }) {
  const ticks = Math.min(...RESOURCES.map((resource) => town.market[resource].history.length));
  return (
    <table className="w-full text-left text-sm">
      <caption className="mb-2 text-left text-sm text-ash">
        Prices at tick {town.tick}, with the lowest and highest of the last {ticks} ticks
      </caption>
      <thead className="text-ash">
        <tr className="border-b border-seam [&>th]:py-2 [&>th]:font-normal">
          <th scope="col">Good</th>
          <th scope="col" className="text-right">Usual</th>
          <th scope="col" className="text-right">Tick {town.tick}</th>
          <th scope="col" className="text-right">Low</th>
          <th scope="col" className="text-right">High</th>
        </tr>
      </thead>
      <tbody className="[&_td]:text-right [&_td]:font-mono [&_td]:whitespace-nowrap">
        {RESOURCES.map((resource) => {
          const { price, basePrice, history } = town.market[resource];
          return (
            <tr key={resource} className="border-b border-seam/60 [&>*]:py-3">
              <th scope="row" className="font-serif text-lg font-normal capitalize">
                {resource}
              </th>
              <td className="text-ash">{formatMoney(basePrice)}</td>
              <td className="text-ember">{formatMoney(price)}</td>
              <td>{formatMoney(Math.min(price, ...history))}</td>
              <td>{formatMoney(Math.max(price, ...history))}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const SAMPLES = [
  { label: "About somebody else", before: 0, after: 19 },
  { label: "Hostile", before: 6, after: 11 },
  { label: "Neutral", before: 13, after: 11 },
  { label: "Friendly", before: 61, after: 58 },
];

/** Counted from two saved answers of /api/town, which keeps the latest 80 conversations. */
function Talk() {
  return (
    <table className="w-full text-left text-sm">
      <caption className="mb-2 text-left text-sm text-ash">
        Two samples of 80 remarks, from before and after the changes. They are samples, not totals for the whole run.
      </caption>
      <thead className="text-ash">
        <tr className="border-b border-seam [&>th]:py-2 [&>th]:align-bottom [&>th]:font-normal">
          <th scope="col">Remarks</th>
          <th scope="col" className="pl-3 text-right">Ticks 35 to 106</th>
          <th scope="col" className="pl-3 text-right">Ticks 156 to 176</th>
        </tr>
      </thead>
      <tbody>
        {SAMPLES.map(({ label, before, after }, i) => (
          <tr key={label} className="border-b border-seam/60 [&>*]:py-3">
            <th scope="row" className={`font-normal ${i === 0 ? "font-serif text-lg" : ""}`}>
              {label}
            </th>
            <td className={`text-right font-mono ${i === 0 ? "text-2xl" : ""}`}>{before}</td>
            <td className={`text-right font-mono ${i === 0 ? "text-2xl text-ember" : ""}`}>{after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Feud() {
  const days: [string, ReactNode][] = [
    ["Day 35", "Abigail turns down four tons of Edmund’s coal at £9 4s. Too dear, she says."],
    [
      "Day 38",
      <>
        Edmund offers £24 for twenty bolts of her cloth. It is “not a fair price, it is a theft with a smile,” she tells him
        at the Red Lion. They are rivals from that night.
      </>,
    ],
    ["Day 41", <>At the Red Lion he complains that she harangues him in company. “A broker’s low offer is a low offer, not a theft and not an insult,” she answers.</>],
    ["Day 42", "Edmund and Eliza Marlowe talk Abigail over between themselves."],
    ["Day 44", "Edmund and Eliza become firm allies. She sells him 10 bars of iron for £22."],
  ];
  return (
    <figure className="bg-newsprint px-5 py-6 text-ink shadow-xl shadow-black/50 sm:px-8">
      <figcaption>
        <p className="text-center font-serif text-3xl leading-tight text-balance">Abigail Stokes and Edmund Fairleigh</p>
        <p className="mt-3 border-y-2 border-ink py-1 text-center text-sm">A quarrel in five entries</p>
      </figcaption>
      <ol className="mt-2 divide-y divide-ink/25 font-serif leading-relaxed">
        {days.map(([day, text]) => (
          <li key={day} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3 py-3">
            <span className="font-semibold">{day}</span>
            <span>{text}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

function Character({ id, name, trade, children }: { id: string; name: string; trade: string; children: ReactNode }) {
  return (
    <li className="flex gap-4 py-5">
      <AgentPortrait agent={{ id, name, status: "active" }} size="xl" />
      <div className="min-w-0">
        <h4 className="font-serif text-xl leading-tight">{name}</h4>
        <p className="text-sm text-brass">{trade}</p>
        <p className="mt-1.5 max-w-[56ch] text-base">{children}</p>
      </div>
    </li>
  );
}

function Bonds({ figures }: { figures: Figures }) {
  const names = new Map(figures.people.map(({ agent }) => [agent.id, agent.name.split(" ")[0]]));
  const line = (bonds: Figures["alliances"]) =>
    bonds.map(({ a, b, sinceTick }) => (
      <li key={`${a}-${b}`} className="whitespace-nowrap">
        {names.get(a)} and {names.get(b)} <span className="text-ash">day {dayOfTick(sinceTick)}</span>
      </li>
    ));
  const list = "mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm";
  return (
    <div className="mt-6 space-y-4">
      {figures.alliances.length > 0 && (
        <div>
          <h4 className="text-sm text-moss">Allies at tick {figures.tick}, and since when</h4>
          <ul className={list}>{line(figures.alliances)}</ul>
        </div>
      )}
      {figures.rivalries.length > 0 && (
        <div>
          <h4 className="text-sm text-rust">Rivals</h4>
          <ul className={list}>{line(figures.rivalries)}</ul>
        </div>
      )}
    </div>
  );
}
