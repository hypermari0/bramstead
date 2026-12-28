"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { EXPERIMENT_PAUSED } from "@/lib/pause";
import { dateLabel, dayOfTick, phaseOfTick } from "@/lib/sim/calendar";
import {
  buildDigest,
  isNotable,
  notableCount,
  type Digest,
  type DigestDay,
  type DigestFortune,
  type DigestMoment,
  type DigestPrice,
} from "@/lib/sim/digest";
import { formatMoney } from "@/lib/sim/money";
import { AgentPortrait } from "./AgentPortrait";
import { GoodGlyph } from "./glyphs";
import { useTown } from "./TownProvider";

const withoutYear = (label: string) => label.replace(/ \d{4}$/, "");

function when(tick: number): string {
  return `${phaseOfTick(tick)}, ${withoutYear(dateLabel(dayOfTick(tick)))}`;
}

function signed(pounds: number): string {
  return `${pounds > 0 ? "+" : ""}${formatMoney(pounds)}`;
}

const TITLE = EXPERIMENT_PAUSED ? "Last days recorded" : "While you were away";

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * What happened over the last real day, for someone who was not watching.
 * A small button to lay over a corner of the map; it opens the digest in a
 * drawer (a sheet from the bottom on a phone) and leaves the map alone until asked.
 */
export function DigestPanel() {
  const { snapshot, selectedAgentId, selectAgent } = useTown();
  const digest = useMemo(() => snapshot.digest ?? buildDigest(snapshot.state), [snapshot]);
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialogId = useId();

  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }, []);

  // One drawer at a time: someone chosen from the digest, or anywhere else, takes its place.
  useEffect(() => {
    if (selectedAgentId) setOpen(false);
  }, [selectedAgentId]);

  if (digest.tick < 1) return null;

  const notable = notableCount(digest);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        onClick={() => {
          selectAgent(null);
          setOpen(true);
        }}
        className="absolute top-3 right-3 z-10 flex items-center gap-1.5 rounded-sm border border-seam bg-slate/90 px-2.5 py-1 text-xs text-linen hover:bg-lift"
      >
        {TITLE}
        {notable > 0 && (
          <>
            <span
              aria-hidden="true"
              className="min-w-4 rounded-full bg-brass px-1 text-center text-[0.6875rem] leading-4 font-semibold text-night"
            >
              {notable}
            </span>
            <span className="sr-only">, {notable === 1 ? "1 notable event" : `${notable} notable events`}</span>
          </>
        )}
      </button>
      {open && (
        <Drawer
          id={dialogId}
          digest={digest}
          onClose={close}
          // Whoever is chosen opens the dossier, and when that closes focus comes back to the button.
          onPick={(agentId) => {
            trigger.current?.focus({ preventScroll: true });
            selectAgent(agentId);
          }}
        />
      )}
    </>
  );
}

function Drawer({
  id,
  digest,
  onClose,
  onPick,
}: {
  id: string;
  digest: Digest;
  onClose: () => void;
  onPick: (agentId: string) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const first = withoutYear(dateLabel(digest.firstDay));
  const last = withoutYear(dateLabel(digest.lastDay));

  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  // Tab stays inside the drawer while it is open.
  const keepFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab" || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const [head, tail] = [items[0], items[items.length - 1]];
    if (!head || !tail) return;
    if (event.shiftKey && (document.activeElement === head || document.activeElement === panel.current)) {
      event.preventDefault();
      tail.focus();
    } else if (!event.shiftKey && document.activeElement === tail) {
      event.preventDefault();
      head.focus();
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-30">
      <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-night/60" />
      <div
        ref={panel}
        id={id}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={keepFocus}
        className="sheet absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-md border-t border-seam bg-slate shadow-2xl shadow-black/60 outline-none md:inset-x-auto md:inset-y-0 md:right-0 md:max-h-none md:w-[28rem] md:rounded-none md:border-t-0 md:border-l"
      >
        <div className="flex items-start justify-between gap-3 border-b border-seam px-5 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="font-serif text-xl leading-tight">
              {TITLE}
            </h2>
            <p className="mt-0.5 text-sm text-ash">
              {digest.partial ? "Since the town opened" : EXPERIMENT_PAUSED ? "The last 24 ticks before the pause" : "The last 24 hours"}
              <span aria-hidden="true"> · </span>
              <span className="sr-only">, </span>
              {first === last ? first : `${first} to ${last}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mt-0.5 -mr-2 rounded-sm p-2 text-ash hover:bg-lift hover:text-linen"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.75}>
              <path d="m3 3 10 10M13 3 3 13" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-4 pb-6">
          <DigestBody digest={digest} onPick={onPick} />
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function DigestBody({ digest, onPick }: { digest: Digest; onPick: (agentId: string) => void }) {
  const { agents } = useTown();
  const quiet = digest.moments.length === 0 && digest.quotes.length === 0;
  // A digest cached before a deploy can lack fields added since.
  const days = digest.days ?? [];

  return (
    <div className="grid gap-y-6">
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

      {days.length > 0 && (
        <Block title="Day by day">
          <ol>
            {days.map((day) => (
              <DayArc key={day.day} day={day} onPick={onPick} />
            ))}
          </ol>
        </Block>
      )}

      <Block title="What happened">
        {quiet ? (
          <p className="text-ash">A quiet spell. Nothing out of the ordinary was recorded.</p>
        ) : (
          <ul>
            {digest.moments.map((moment) => (
              <Moment key={moment.id} moment={moment} onPick={onPick} />
            ))}
            {digest.quotes.map((quote) => (
              <li key={quote.id} className="border-b border-seam/50 py-2 last:border-0">
                <p className="text-xs text-ash">
                  <button
                    type="button"
                    className="text-linen underline-offset-2 hover:underline disabled:no-underline"
                    disabled={!quote.speakerId || !agents.has(quote.speakerId)}
                    onClick={() => quote.speakerId && onPick(quote.speakerId)}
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

      <div className="grid content-start gap-6">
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
              <FortuneList label="Gained" fortunes={digest.gainers} onPick={onPick} />
              <FortuneList label="Lost" fortunes={digest.losers} onPick={onPick} />
              <p className="mt-2 text-xs text-ash">
                Cash taken in from selling, less cash spent on buying. Goods in hand and debts are not counted.
              </p>
            </>
          )}
        </Block>
      </div>

      <p className="text-sm text-ash">
        <Total n={digest.totals.trades} one="trade" many="trades" />
        {digest.totals.trades > 0 && <> worth {formatMoney(digest.totals.turnover)}</>}, <Total n={digest.totals.loans} one="loan" many="loans" />
        {digest.totals.loans > 0 && <> of {formatMoney(digest.totals.borrowed)}</>}, <Total n={digest.totals.bankruptcies} one="ruin" many="ruins" /> and{" "}
        <Total n={digest.totals.remarks} one="remark" many="remarks" /> overheard.
      </p>
    </div>
  );
}

/** One day's arc: the work done by daylight, then what was settled or broke at the Red Lion. */
function DayArc({ day, onPick }: { day: DigestDay; onPick: (agentId: string) => void }) {
  const { agents } = useTown();
  const exchange = day.exchange;
  const person = (id: string | null, name: string) =>
    id && agents.has(id) ? (
      <button type="button" className="text-linen underline-offset-2 hover:underline" onClick={() => onPick(id)}>
        {name}
      </button>
    ) : (
      <span className="text-linen">{name}</span>
    );

  return (
    <li className="border-b border-seam/50 py-2 first:pt-0 last:border-0">
      <p className="text-xs text-ash">{withoutYear(day.dateLabel)}</p>
      {day.byDay.length > 0 && (
        <div className="mt-1">
          <p className="text-xs text-brass">By day</p>
          <ul className="list-disc pl-4 text-sm leading-snug">
            {day.byDay.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {(day.atNight.length > 0 || exchange) && (
        <div className="mt-1.5">
          <p className="text-xs text-brass">At the Red Lion</p>
          <ul className="list-disc pl-4 text-sm leading-snug">
            {day.atNight.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {exchange && (
            <figure className="mt-1 border-l-2 border-seam pl-2 text-sm leading-snug">
              <p>
                {person(exchange.speakerId, exchange.speaker)}:{" "}
                <q className={`font-serif ${exchange.hostile ? "text-rust" : ""}`}>{exchange.message}</q>
              </p>
              <p>
                {person(exchange.answererId, exchange.answerer)}:{" "}
                <q className={`font-serif ${exchange.hostile ? "text-rust" : ""}`}>{exchange.answer}</q>
              </p>
            </figure>
          )}
        </div>
      )}
    </li>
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

function Moment({ moment, onPick }: { moment: DigestMoment; onPick: (agentId: string) => void }) {
  const { agents } = useTown();
  const agent = moment.agentId ? agents.get(moment.agentId) : undefined;
  const notable = isNotable(moment.kind);

  return (
    <li className="flex gap-2.5 border-b border-seam/50 py-2 first:pt-0 last:border-0">
      {agent ? (
        <button
          type="button"
          onClick={() => onPick(agent.id)}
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

function FortuneList({ label, fortunes, onPick }: { label: string; fortunes: DigestFortune[]; onPick: (agentId: string) => void }) {
  const { agents } = useTown();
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
                onClick={() => onPick(fortune.agentId)}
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
