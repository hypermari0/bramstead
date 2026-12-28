"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { EXPERIMENT_PAUSED } from "@/lib/pause";
import { dateLabel, dayOfTick, phaseOfTick } from "@/lib/sim/calendar";
import { formatMoney } from "@/lib/sim/money";
import { StatusBadge } from "../Masthead";
import { useTown } from "../TownProvider";

/** The state of the town in one line, kept current by the same feed as the live view. */
export function TownPulse() {
  const { snapshot, source } = useTown();
  const { tick, treasury, agents, gazettes } = snapshot.state;
  const active = agents.filter((agent) => agent.status === "active").length;
  const bankrupt = agents.length - active;
  const edition = gazettes.at(-1);

  return (
    <section aria-labelledby="pulse-heading">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pb-3">
        <h2 id="pulse-heading" className="font-serif text-xl">
          {EXPERIMENT_PAUSED ? "Where the town stands" : "The town at this hour"}
        </h2>
        <StatusBadge />
        {source.kind === "demo" && (
          <p className="text-sm text-ash">
            {source.problem ? "The live town could not be reached. " : ""}
            This stand-in is played by a scripted policy, not a language model.
          </p>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-px border-y border-seam bg-seam md:grid-cols-3 lg:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,2fr)]">
        <Reading
          label="Day and tick"
          value={`Day ${dayOfTick(tick)}, tick ${tick}`}
          note={`${dateLabel(dayOfTick(tick))}, ${phaseOfTick(tick).toLowerCase()}`}
          className="col-span-2 md:col-span-1"
        />
        <Reading label="Town treasury" value={formatMoney(treasury)} note="holds the bank’s coin" />
        <Reading
          label="Active agents"
          value={`${active} of ${agents.length}`}
          note={bankrupt === 0 ? "nobody is bankrupt" : bankrupt === 1 ? "one is bankrupt" : `${bankrupt} are bankrupt`}
        />
        <div className="col-span-2 bg-slate px-4 py-3 md:col-span-3 md:px-5 lg:col-span-1">
          <dt className="text-sm text-ash">
            Latest from <cite>The Bramstead Gazette</cite>
          </dt>
          <dd className="mt-0.5 font-serif text-xl leading-snug text-balance">
            {edition ? (
              <Link href="/gazette" className="hover:text-ember">
                {edition.headline}
              </Link>
            ) : (
              <span className="text-ash">The first edition is printed at the end of the first day.</span>
            )}
          </dd>
        </div>
      </dl>
    </section>
  );
}

function Reading({ label, value, note, className = "" }: { label: string; value: ReactNode; note: string; className?: string }) {
  return (
    <div className={`bg-slate px-4 py-3 md:px-5 ${className}`}>
      <dt className="text-sm text-ash">{label}</dt>
      <dd>
        <span className="block font-mono text-xl">{value}</span>
        <span className="block text-xs text-ash">{note}</span>
      </dd>
    </div>
  );
}
