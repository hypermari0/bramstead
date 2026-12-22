"use client";

import { useState } from "react";
import { totalDebt } from "@/lib/sim/engine";
import { recentAverage } from "@/lib/sim/market";
import { formatMoney } from "@/lib/sim/money";
import { RESOURCES, type MarketPrice } from "@/lib/sim/types";
import { GoodGlyph } from "./glyphs";
import { useTown } from "./TownProvider";

export function MarketBar() {
  const { state } = useTown().snapshot;
  const debt = totalDebt(state);
  const borrowers = state.agents.filter((agent) => agent.debt > 0).length;

  return (
    <section
      aria-label="Market and economy"
      className="grid grid-cols-2 gap-px border-y border-seam bg-seam lg:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,0.8fr)_minmax(0,0.8fr)]"
    >
      {RESOURCES.map((resource) => (
        <PriceTile key={resource} entry={state.market[resource]} />
      ))}
      <Sum label="Town treasury" value={formatMoney(state.treasury)} note="holds the bank’s coin" />
      <Sum
        label="Town debt"
        value={formatMoney(debt)}
        note={borrowers === 1 ? "owed by one person" : `owed by ${borrowers} people`}
      />
    </section>
  );
}

function Sum({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="bg-slate px-4 py-3 md:px-5">
      <p className="text-sm text-ash">{label}</p>
      <p className="font-mono text-xl">{value}</p>
      <p className="text-xs text-ash">{note}</p>
    </div>
  );
}

function PriceTile({ entry }: { entry: MarketPrice }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const change = Math.round((entry.price / entry.dayOpenPrice - 1) * 100);
  const trend =
    change > 0
      ? { mark: "▲", text: `${change}% today`, tone: "text-ember" }
      : change < 0
        ? { mark: "▼", text: `${-change}% today`, tone: "text-water" }
        : { mark: "■", text: "steady today", tone: "text-ash" };
  const past = hovered === null ? null : entry.history[hovered];
  const age = hovered === null ? 0 : entry.history.length - 1 - hovered;

  return (
    <div className="flex items-center justify-between gap-3 bg-slate px-4 py-3 md:px-5">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-sm text-ash">
          <GoodGlyph resource={entry.resource} className="size-4 text-brass" />
          <span className="capitalize">{entry.resource}</span>
        </p>
        <p className="font-mono text-xl whitespace-nowrap">{formatMoney(past ?? entry.price)}</p>
        <p className="text-xs whitespace-nowrap text-ash">
          {past !== null && past !== undefined && age > 0 ? (
            `${age} ${age === 1 ? "tick" : "ticks"} ago`
          ) : (
            <>
              <span className={trend.tone} aria-hidden="true">
                {trend.mark}
              </span>{" "}
              <span className="sr-only">{change > 0 ? "up" : change < 0 ? "down" : ""}</span>
              {trend.text}
            </>
          )}
        </p>
      </div>
      <Sparkline values={entry.history} average={recentAverage(entry)} hovered={hovered} onHover={setHovered} name={entry.resource} />
    </div>
  );
}

const WIDTH = 96;
const HEIGHT = 40;

function Sparkline({
  values,
  average,
  hovered,
  onHover,
  name,
}: {
  values: number[];
  average: number;
  hovered: number | null;
  onHover: (index: number | null) => void;
  name: string;
}) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || 1;
  const x = (i: number) => (values.length < 2 ? WIDTH / 2 : 3 + (i / (values.length - 1)) * (WIDTH - 6));
  const y = (value: number) => 4 + (1 - (value - low) / span) * (HEIGHT - 8);
  const shown = hovered !== null && hovered < values.length ? hovered : values.length - 1;

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="hidden h-10 w-24 shrink-0 touch-none min-[420px]:block"
      role="img"
      aria-label={`Price of ${name} over the last ${values.length} ticks, from ${formatMoney(Math.min(...values))} to ${formatMoney(Math.max(...values))}. The dotted line marks the average, ${formatMoney(average)}.`}
      onPointerMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        const share = (event.clientX - box.left) / box.width;
        onHover(Math.max(0, Math.min(values.length - 1, Math.round(share * (values.length - 1)))));
      }}
      onPointerLeave={() => onHover(null)}
    >
      <line x1={0} x2={WIDTH} y1={y(average)} y2={y(average)} stroke="var(--color-seam)" strokeDasharray="2 3" />
      <polyline
        points={values.map((value, i) => `${x(i)},${y(value)}`).join(" ")}
        fill="none"
        stroke="var(--color-brass)"
        strokeWidth={1.75}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx={x(shown)} cy={y(values[shown] ?? average)} r={3} fill="var(--color-ember)" stroke="var(--color-slate)" strokeWidth={1.5} />
    </svg>
  );
}
