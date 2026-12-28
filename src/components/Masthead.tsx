"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { EXPERIMENT_PAUSED } from "@/lib/pause";
import { dateLabel, dayOfTick, phaseOfTick } from "@/lib/sim/calendar";
import { useTown, type Connection } from "./TownProvider";

export function Masthead() {
  const { snapshot, source } = useTown();
  const { tick } = snapshot.state;

  return (
    <header>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 px-4 pt-5 pb-4 md:px-8">
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <p className="font-serif text-4xl leading-none text-linen md:text-5xl">Bramstead</p>
          <p className="text-ash" suppressHydrationWarning>
            {dateLabel(dayOfTick(tick))}, {phaseOfTick(tick).toLowerCase()}
          </p>
        </div>
        <StatusBadge />
      </div>
      {source.kind === "demo" && (
        <p className="border-t border-seam bg-lift px-4 py-2 text-sm text-linen md:px-8">
          <strong className="font-semibold text-ember">Demo mode.</strong>{" "}
          {source.problem
            ? "The live town could not be reached, so this is a stand-in."
            : "This is a stand-in for the live town."}{" "}
          {EXPERIMENT_PAUSED
            ? "It was played out by a scripted policy, not a language model, and it stands still while the experiment is paused."
            : "It is played out in your browser by a scripted policy, not a language model, and it starts over when you reload."}{" "}
          {EXPERIMENT_PAUSED && <FindingsLink />}
        </p>
      )}
      {source.kind === "live" && EXPERIMENT_PAUSED && (
        <p className="border-t border-seam bg-lift px-4 py-2 text-sm text-linen md:px-8">
          The simulation is paused at its last recorded tick, {tick}. The town, its 3D view and its chronicles remain open
          to explore. <FindingsLink />
        </p>
      )}
    </header>
  );
}

function FindingsLink() {
  return (
    <Link href="/#findings" className="font-semibold whitespace-nowrap text-ember underline underline-offset-4 hover:text-linen">
      Read the findings
    </Link>
  );
}

function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function ago(from: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(from)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

const MINDS = { llm: "language model", mock: "scripted policy", mixed: "language model, partly scripted" } as const;

export function StatusBadge() {
  const { connection } = useTown();
  return connection === "paused" ? <PausedBadge /> : <RunningBadge connection={connection} />;
}

const UTC_DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" };

/** No clock runs here: the date of the last tick does not change. */
function PausedBadge() {
  const { snapshot } = useTown();
  return (
    <p role="status" className="flex flex-wrap items-center gap-x-2 rounded-2xl border border-brass/60 px-3 py-1 text-sm">
      <span className="size-2 rounded-full bg-brass" aria-hidden="true" />
      <span className="font-medium">Experiment Paused · Archived State</span>
      {snapshot.updatedAt && (
        <span className="text-ash">
          {MINDS[snapshot.mind]}, last tick {new Date(snapshot.updatedAt).toLocaleDateString("en-GB", UTC_DAY)}
        </span>
      )}
    </p>
  );
}

function RunningBadge({ connection }: { connection: Exclude<Connection, "paused"> }) {
  const { snapshot } = useTown();
  const now = useNow();
  const looks = {
    demo: { dot: "bg-ember", label: "Demo mode" },
    live: { dot: "bg-moss", label: "Live" },
    lost: { dot: "bg-rust", label: "Live, connection lost" },
  } as const;
  const { dot, label } = looks[connection];

  return (
    <p role="status" className="flex items-center gap-2 rounded-full border border-seam px-3 py-1 text-sm">
      <span className={`size-2 rounded-full ${dot}`} aria-hidden="true" />
      <span className="font-medium">{label}</span>
      {snapshot.updatedAt && now !== null && (
        <span className="text-ash">
          {MINDS[snapshot.mind]}, last tick {ago(snapshot.updatedAt, now)}
        </span>
      )}
    </p>
  );
}
