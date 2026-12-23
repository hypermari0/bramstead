"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { dateLabel, dayOfTick, phaseOfTick } from "@/lib/sim/calendar";
import { buildDigest, type Digest, type DigestFortune, type DigestMoment, type DigestPrice } from "@/lib/sim/digest";
import { formatMoney } from "@/lib/sim/money";
import { AgentPortrait } from "./AgentPortrait";
import { GoodGlyph } from "./glyphs";
import { useTown } from "./TownProvider";

/** From this width up, the digest opens by itself. Below it, the map comes first. */
const WIDE = "(min-width: 768px)";

const withoutYear = (label: string) => label.replace(/ \d{4}$/, "");

function when(tick: number): string {
  return `${phaseOfTick(tick)}, ${withoutYear(dateLabel(dayOfTick(tick)))}`;
}

function signed(pounds: number): string {
  return `${pounds > 0 ? "+" : ""}${formatMoney(pounds)}`;
}

/** What happened over the last real day, for someone who was not watching. */
export function DailyDigest() {
  const { snapshot } = useTown();
  const digest = useMemo(() => snapshot.digest ?? buildDigest(snapshot.state), [snapshot]);
  // Null until the reader chooses; then it is theirs to keep, whatever the screen does.
  const [chosen, setChosen] = useState<boolean | null>(null);
  // Null until the browser has reported its width. Until then the stylesheet decides.
  const [wide, setWide] = useState<boolean | null>(null);
  const bodyId = useId();

  useEffect(() => {
    const query = window.matchMedia(WIDE);
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  if (digest.tick < 1) return null;

  const pending = chosen === null && wide === null;
  const open = chosen ?? wide ?? false;
  const newest = digest.headlines[0];
  const first = withoutYear(dateLabel(digest.firstDay));
  const last = withoutYear(dateLabel(digest.lastDay));

  return (
    <section aria-labelledby="digest-heading" className="rounded-sm border border-seam bg-slate">
      <h2 id="digest-heading" className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setChosen(!open)}
          className="flex w-full items-start justify-between gap-4 px-4 py-3 text-left md:px-5"
        >
          <span className="min-w-0">
            <span className="block font-serif text-xl leading-tight">While you were away</span>
            <span className="mt-0.5 block text-sm text-ash">
              {digest.partial ? "Since the town opened" : "The last 24 hours"}
              <span aria-hidden="true"> · </span>
              <span className="sr-only">, </span>
              {first === last ? first : `${first} to ${last}`}
            </span>
            {!open && newest && (
              <span className={`mt-1.5 block truncate font-serif text-base text-ember ${pending ? "md:hidden" : ""}`}>
                {newest.headline}
              </span>
            )}
          </span>
          <span
            aria-hidden="true"
            className={`mt-1.5 shrink-0 text-ash transition-transform motion-reduce:transition-none ${open ? "rotate-180" : pending ? "md:rotate-180" : ""}`}
          >
            <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.75}>
              <path d="m3 6 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="sr-only">{open ? "Hide" : "Show"}</span>
        </button>
      </h2>

      <div
        id={bodyId}
        hidden={pending ? undefined : !open}
        className={`border-t border-seam px-4 pt-4 pb-5 md:px-5 ${pending ? "max-md:hidden" : ""}`}
      >
        <DigestBody digest={digest} />
      </div>
    </section>
  );
}

function DigestBody({ digest }: { digest: Digest }) {
  const { agents, selectAgent } = useTown();
  const quiet = digest.moments.length === 0 && digest.quotes.length === 0;

  return (
    <div className="grid gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
      <Block title="From the Gazette">
        {digest.headlines.length === 0 ? (
          <p className="text-ash">No paper has gone to press in this time.</p>
        ) : (
          <ul>
            {digest.headlines.map((edition) => (
              <li key={edition.day} className="border-b border-seam/50 py-2 first:pt-0 last:border-0">
                <p className="text-xs text-ash">{withoutYear(edition.dateLabel)}</p>
                <p className="font-serif text-base leading-snug">{edition.headline}</p>
              </li>
            ))}
          </ul>
        )}
      </Block>

      <Block title="What happened">
        {quiet ? (
          <p className="text-ash">A quiet spell. Nothing out of the ordinary was recorded.</p>
        ) : (
          <ul>
            {digest.moments.map((moment) => (
              <Moment key={moment.id} moment={moment} />
            ))}
            {digest.quotes.map((quote) => (
              <li key={quote.id} className="border-b border-seam/50 py-2 last:border-0">
                <p className="text-xs text-ash">
                  <button
                    type="button"
                    className="text-linen underline-offset-2 hover:underline disabled:no-underline"
                    disabled={!quote.speakerId || !agents.has(quote.speakerId)}
                    onClick={() => quote.speakerId && selectAgent(quote.speakerId)}
                  >
                    {quote.speaker}
                  </button>
                  {quote.listener && <> to {quote.listener}</>}
                  {quote.about && <>, about {quote.about}</>}
                  <span aria-hidden="true"> · </span>
                  <span className="sr-only">, </span>
                  {when(quote.tick)}
                </p>
                <p className={`font-serif text-base leading-snug ${quote.hostile ? "text-rust" : ""}`}>“{quote.message}”</p>
              </li>
            ))}
          </ul>
        )}
      </Block>

      <div className="grid content-start gap-6 md:col-span-2 md:grid-cols-2 xl:col-span-1 xl:grid-cols-1">
        <Block title="Prices">
          <ul>
            {digest.prices.map((price) => (
              <PriceRow key={price.resource} price={price} />
            ))}
          </ul>
        </Block>
        <Block title="Fortunes">
          {digest.gainers.length === 0 && digest.losers.length === 0 ? (
            <p className="text-ash">No one traded for coin in this time.</p>
          ) : (
            <>
              <FortuneList label="Gained" fortunes={digest.gainers} />
              <FortuneList label="Lost" fortunes={digest.losers} />
              <p className="mt-2 text-xs text-ash">
                Cash taken in from selling, less cash spent on buying. Goods in hand and debts are not counted.
              </p>
            </>
          )}
        </Block>
      </div>

      <p className="text-sm text-ash md:col-span-2 xl:col-span-3">
        <Total n={digest.totals.trades} one="trade" many="trades" />
        {digest.totals.trades > 0 && <> worth {formatMoney(digest.totals.turnover)}</>}, <Total n={digest.totals.loans} one="loan" many="loans" />
        {digest.totals.loans > 0 && <> of {formatMoney(digest.totals.borrowed)}</>}, <Total n={digest.totals.bankruptcies} one="ruin" many="ruins" /> and{" "}
        <Total n={digest.totals.remarks} one="remark" many="remarks" /> overheard.
      </p>
    </div>
  );
}

function Total({ n, one, many }: { n: number; one: string; many: string }) {
  return (
    <span className="text-linen">
      {n} {n === 1 ? one : many}
    </span>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-sm text-ash">{title}</h3>
      {children}
    </div>
  );
}

function Moment({ moment }: { moment: DigestMoment }) {
  const { agents, selectAgent } = useTown();
  const agent = moment.agentId ? agents.get(moment.agentId) : undefined;
  const notable = moment.kind === "ruin" || moment.kind === "news" || moment.kind === "bond" || moment.kind === "price";

  return (
    <li className="flex gap-2.5 border-b border-seam/50 py-2 first:pt-0 last:border-0">
      {agent ? (
        <button
          type="button"
          onClick={() => selectAgent(agent.id)}
          aria-label={`Look at ${agent.name}`}
          className="mt-0.5 self-start rounded-full"
        >
          <AgentPortrait agent={agent} size="md" />
        </button>
      ) : (
        <span className="mt-2 ml-2 mr-2 size-2 shrink-0 rotate-45 self-start bg-brass" aria-hidden="true" />
      )}
      <div className="min-w-0 text-sm leading-snug">
        <p className={notable ? "font-serif text-base leading-snug text-ember" : ""}>{moment.text}</p>
        <p className="mt-0.5 text-xs text-ash">{when(moment.tick)}</p>
      </div>
    </li>
  );
}

function PriceRow({ price }: { price: DigestPrice }) {
  const change = Math.round(price.change * 100);
  const trend =
    change > 0
      ? { mark: "▲", word: "up", tone: "text-ember" }
      : change < 0
        ? { mark: "▼", word: "down", tone: "text-water" }
        : { mark: "■", word: "unchanged", tone: "text-ash" };

  return (
    <li className="flex items-center justify-between gap-3 border-b border-seam/50 py-1.5 first:pt-0 last:border-0">
      <span className="flex items-center gap-1.5 capitalize">
        <GoodGlyph resource={price.resource} className="size-4 text-brass" />
        {price.resource}
      </span>
      <span className="text-right font-mono text-sm whitespace-nowrap">
        {formatMoney(price.from)} → {formatMoney(price.to)}{" "}
        <span className={`inline-block w-14 ${trend.tone}`}>
          <span aria-hidden="true">{trend.mark}</span> <span className="sr-only">{trend.word} </span>
          {change === 0 ? "" : `${Math.abs(change)}%`}
        </span>
      </span>
    </li>
  );
}

function FortuneList({ label, fortunes }: { label: string; fortunes: DigestFortune[] }) {
  const { agents, selectAgent } = useTown();
  if (fortunes.length === 0) return null;

  return (
    <div className="mt-2 first:mt-0">
      <h4 className="text-xs text-ash">{label}</h4>
      <ul>
        {fortunes.map((fortune) => {
          const agent = agents.get(fortune.agentId);
          return (
            <li key={fortune.agentId} className="flex items-center justify-between gap-3 py-1">
              <button
                type="button"
                onClick={() => selectAgent(fortune.agentId)}
                className="flex min-w-0 items-center gap-2 text-left"
              >
                {agent && <AgentPortrait agent={agent} size="sm" />}
                <span className="truncate">{fortune.name}</span>
              </button>
              <span className={`font-mono text-sm whitespace-nowrap ${fortune.net < 0 ? "text-rust" : "text-moss"}`}>
                {signed(fortune.net)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
