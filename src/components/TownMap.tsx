"use client";

import dynamic from "next/dynamic";
import { useState, useSyncExternalStore } from "react";
import { phaseOfTick } from "@/lib/sim/calendar";
import type { Location, LocationId } from "@/lib/sim/types";
import { AgentPortrait } from "./AgentPortrait";
import { DigestPanel } from "./DigestPanel";
import { Building } from "./glyphs";
import { useTown } from "./TownProvider";

interface Sheet {
  width: number;
  height: number;
  scale: number;
  perRow: number;
  at: (location: Location) => { x: number; y: number };
}

const WIDE: Sheet = {
  width: 1000,
  height: 640,
  scale: 1,
  perRow: 6,
  at: (location) => ({ x: location.mapX, y: location.mapY }),
};

/** On a narrow screen the same town is folded into two columns, so that no route crosses a building. */
const TALL_POSITIONS: Record<LocationId, { x: number; y: number }> = {
  tavern: { x: 105, y: 85 },
  colliery: { x: 300, y: 85 },
  wharf: { x: 105, y: 335 },
  foundry: { x: 300, y: 335 },
  mill: { x: 105, y: 585 },
  exchange: { x: 300, y: 585 },
};
const TALL: Sheet = {
  width: 400,
  height: 760,
  scale: 0.95,
  perRow: 5,
  at: (location) => TALL_POSITIONS[location.id],
};

/** The diorama needs a browser with WebGL, so it is never rendered on the server. */
const TownMap3D = dynamic(() => import("./TownMap3D"), {
  ssr: false,
  loading: () => (
    <div className="grid aspect-[4/5] w-full place-items-center bg-[#14191e] text-sm text-ash md:aspect-[1000/640]">
      Raising the town…
    </div>
  ),
});

type View = "2d" | "3d";

export function TownMap() {
  const preferred = useSyncExternalStore(subscribeToView, readView, () => "3d" as View);
  const webgl = useSyncExternalStore(subscribeToNothing, hasWebGL, () => true);
  const [failed, setFailed] = useState(false);
  const can3D = webgl && !failed;
  const view: View = preferred === "3d" && can3D ? "3d" : "2d";

  return (
    <section aria-label="Map of the town" className="overflow-hidden rounded-sm border border-seam bg-slate">
      <div className="flex items-center justify-between gap-3 border-b border-seam px-3 py-1.5">
        <p className="min-w-0 truncate text-xs text-ash">
          {view === "3d" ? "The town in relief" : "Survey of the town"}
          {!can3D && preferred === "3d" ? (
            <span className="text-rust"> · 3D is not available in this browser</span>
          ) : null}
        </p>
        <div role="group" aria-label="Map view" className="flex shrink-0 rounded-sm border border-seam p-0.5">
          {(["2d", "3d"] as const).map((option) => {
            const unavailable = option === "3d" && !can3D;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={view === option}
                disabled={unavailable}
                title={unavailable ? "WebGL is not available in this browser" : undefined}
                onClick={() => writeView(option)}
                className={`rounded-[2px] px-2.5 py-0.5 text-xs font-semibold tracking-wider uppercase transition-colors ${
                  view === option ? "bg-brass text-night" : "text-ash hover:text-linen disabled:cursor-not-allowed disabled:opacity-40"
                }`}
              >
                {option}
              </button>
            );
          })}
        </div>
      </div>
      <div className="relative">
        {view === "3d" ? (
          <TownMap3D onFailure={() => setFailed(true)} />
        ) : (
          <>
            <SurveySheet sheet={WIDE} className="hidden aspect-[1000/640] md:block" />
            <SurveySheet sheet={TALL} className="aspect-[400/760] md:hidden" />
          </>
        )}
        <DigestPanel />
      </div>
    </section>
  );
}

// The reader's choice of view outlives the visit, and is shared by every open tab.
const VIEW_KEY = "bramstead:map-view";
let chosenView: View | null = null;
const viewListeners = new Set<() => void>();

function readView(): View {
  if (chosenView === null) {
    try {
      chosenView = window.localStorage.getItem(VIEW_KEY) === "2d" ? "2d" : "3d";
    } catch {
      chosenView = "3d";
    }
  }
  return chosenView;
}

function writeView(view: View): void {
  chosenView = view;
  try {
    window.localStorage.setItem(VIEW_KEY, view);
  } catch {
    // Private browsing: the choice lasts as long as the page.
  }
  for (const listener of viewListeners) listener();
}

function subscribeToView(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== VIEW_KEY) return;
    chosenView = null;
    listener();
  };
  viewListeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    viewListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

let webglSupport: boolean | null = null;

function hasWebGL(): boolean {
  if (webglSupport === null) {
    try {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
      webglSupport = context !== null;
      context?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      webglSupport = false;
    }
  }
  return webglSupport;
}

function subscribeToNothing(): () => void {
  return () => {};
}

function SurveySheet({ sheet, className }: { sheet: Sheet; className: string }) {
  const { snapshot, selectedAgentId, selectAgent, place, setPlace } = useTown();
  const { state, locations } = snapshot;

  return (
    <div className={`survey relative w-full select-none ${className}`} data-phase={phaseOfTick(state.tick)}>
      <SurveyDrawing sheet={sheet} locations={locations} />

      {locations.map((location) => {
        const { x, y } = sheet.at(location);
        const chosen = place === location.id;
        return (
          <div
            key={location.id}
            className="absolute top-0 left-0 w-0"
            style={{ transform: position(x, y + 40 * sheet.scale, sheet) }}
          >
            <button
              type="button"
              aria-pressed={chosen}
              onClick={() => setPlace(chosen ? null : location.id)}
              className={`absolute top-0 w-max -translate-x-1/2 rounded-sm px-2 py-0.5 text-center leading-tight ${
                chosen ? "bg-brass text-night" : "bg-slate/90 hover:bg-lift"
              }`}
            >
              <span className="block font-serif text-[0.9375rem] md:text-lg">
                <span className="md:hidden">{location.shortName}</span>
                <span className="hidden md:inline">{location.name}</span>
              </span>
              <span className={`block text-xs ${chosen ? "text-night" : "text-ash"}`}>{location.trade}</span>
              <span className="sr-only">{chosen ? "Showing only its news. Press to show all." : "Show only its news."}</span>
            </button>
          </div>
        );
      })}

      {locations.flatMap((location) => {
        const present = state.agents.filter((agent) => agent.locationId === location.id);
        const { x, y } = sheet.at(location);
        return present.map((agent, i) => {
          const row = Math.floor(i / sheet.perRow);
          const inRow = Math.min(sheet.perRow, present.length - row * sheet.perRow);
          const dx = ((i % sheet.perRow) - (inRow - 1) / 2) * 36;
          const dy = 64 + row * 35;
          return (
            <div
              key={agent.id}
              className="marker absolute top-0 left-0 w-0 hover:z-10 focus-within:z-10"
              style={{ transform: position(x, y + 40 * sheet.scale, sheet, dx, dy) }}
            >
              <button
                type="button"
                onClick={() => selectAgent(agent.id)}
                aria-label={`${agent.name}, ${agent.profession}, at ${location.name}${agent.status === "bankrupt" ? ", bankrupt" : ""}`}
                className="group absolute -translate-x-1/2 -translate-y-1/2 rounded-full p-0.5"
              >
                <AgentPortrait agent={agent} size="md" selected={agent.id === selectedAgentId} />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-full left-1/2 hidden w-max -translate-x-1/2 rounded-sm border border-seam bg-night px-2 py-0.5 text-xs group-hover:block group-focus-visible:block"
                >
                  {agent.name}
                </span>
              </button>
            </div>
          );
        });
      })}

      <Legend />
    </div>
  );
}

/** The printed sheet: land, routes and buildings, without names or people. */
export function SurveyDrawing({ sheet = WIDE, locations }: { sheet?: Sheet; locations: Location[] }) {
  const byId = new Map(locations.map((location) => [location.id, location]));

  const links = locations.flatMap((from) =>
    from.links
      .filter((link) => from.id < link.to)
      .flatMap((link) => {
        const to = byId.get(link.to);
        return to ? [{ key: `${from.id}-${link.to}`, kind: link.kind, path: curve(sheet.at(from), sheet.at(to), link.kind) }] : [];
      }),
  );

  return (
    <svg viewBox={`0 0 ${sheet.width} ${sheet.height}`} className="absolute inset-0 size-full" aria-hidden="true">
      <Terrain sheet={sheet} />
      {links.map(({ key, kind, path }) =>
        kind === "canal" ? (
          <g key={key} fill="none" strokeLinecap="round">
            <path d={path} stroke="var(--color-water)" strokeWidth={13} opacity={0.75} />
            <path d={path} stroke="#22353d" strokeWidth={10} />
            <path d={path} stroke="var(--color-water)" strokeWidth={1} strokeDasharray="10 14" opacity={0.7} />
          </g>
        ) : (
          <g key={key} fill="none">
            <path d={path} stroke="#8d8063" strokeWidth={8} opacity={0.6} />
            <path d={path} stroke="var(--color-slate)" strokeWidth={5.5} />
            <path d={path} stroke="#8d8063" strokeWidth={1} strokeDasharray="4 6" opacity={0.7} />
          </g>
        ),
      )}
      {locations.map((location) => {
        const { x, y } = sheet.at(location);
        return (
          <g key={location.id} transform={`translate(${x} ${y - 8}) scale(${sheet.scale})`}>
            <ellipse cx={0} cy={42} rx={sheet === WIDE ? 100 : 66} ry={12} fill="var(--color-slate)" />
            <path d="M-92 40.500H92" stroke="#b9ad93" strokeWidth={1.2} />
            <Building id={location.id} />
          </g>
        );
      })}
    </svg>
  );
}

function position(x: number, y: number, sheet: Sheet, dx = 0, dy = 0): string {
  const across = `calc(${((x / sheet.width) * 100).toFixed(3)}cqw + ${dx}px)`;
  const down = `calc(${((y / sheet.height) * 100).toFixed(3)}cqh + ${dy}px)`;
  return `translate(${across}, ${down})`;
}

/** Canals bend gently with the land. Roads take a slightly straighter line. */
function curve(a: { x: number; y: number }, b: { x: number; y: number }, kind: "canal" | "road"): string {
  const bend = kind === "canal" ? 0.14 : -0.08;
  const y1 = a.y + 30;
  const y2 = b.y + 30;
  const cx = (a.x + b.x) / 2 - (y2 - y1) * bend;
  const cy = (y1 + y2) / 2 + (b.x - a.x) * bend;
  return `M${a.x} ${y1}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x} ${y2}`;
}

/** Hachured hills, plough lines and woodland, in the manner of a county survey. */
function Terrain({ sheet }: { sheet: Sheet }) {
  const wide = sheet === WIDE;
  const hills = wide
    ? [
        { x: 60, y: 60, r: 70 },
        { x: 330, y: 55, r: 46 },
        { x: 350, y: 565, r: 60 },
        { x: 670, y: 60, r: 40 },
      ]
    : [
        { x: 15, y: 25, r: 40 },
        { x: 385, y: 235, r: 34 },
      ];
  const woods = wide
    ? [
        [350, 240], [372, 252], [340, 262], [660, 250], [682, 238], [676, 262], [60, 330], [44, 344],
        [78, 348], [615, 560], [640, 572], [598, 578], [950, 330], [964, 346], [40, 590], [64, 600],
      ]
    : [
        [200, 210], [214, 220], [192, 226], [30, 240], [200, 480], [216, 490], [385, 500], [20, 720], [380, 735],
      ];
  const fields = wide
    ? [
        { x: 620, y: 330, w: 90, h: 60, turn: -14 },
        { x: 290, y: 400, w: 80, h: 56, turn: 10 },
        { x: 900, y: 40, w: 80, h: 56, turn: 8 },
        { x: 120, y: 285, w: 74, h: 44, turn: -6 },
      ]
    : [{ x: 160, y: 700, w: 80, h: 44, turn: -8 }];

  return (
    <g stroke="#8d8063" fill="none" strokeWidth={0.8} opacity={0.42}>
      {hills.map(({ x, y, r }) => (
        <g key={`${x}-${y}`}>
          {Array.from({ length: 40 }, (_, i) => {
            const angle = (i / 40) * Math.PI * 2;
            const inner = r * (0.45 + (i % 3) * 0.05);
            const outer = r * (0.85 + (i % 4) * 0.06);
            const point = (radius: number) =>
              `${(x + Math.cos(angle) * radius * 1.35).toFixed(1)} ${(y + Math.sin(angle) * radius * 0.7).toFixed(1)}`;
            return <path key={i} d={`M${point(inner)}L${point(outer)}`} />;
          })}
        </g>
      ))}
      {fields.map(({ x, y, w, h, turn }) => (
        <g key={`${x}-${y}`} transform={`rotate(${turn} ${x} ${y})`} opacity={0.7}>
          <rect x={x} y={y} width={w} height={h} />
          {Array.from({ length: Math.floor(h / 7) }, (_, i) => (
            <path key={i} d={`M${x + 3} ${y + 5 + i * 7}h${w - 6}`} strokeDasharray="6 3" />
          ))}
        </g>
      ))}
      {woods.map(([x, y]) => (
        <path key={`${x}-${y}`} d={`M${x} ${y! + 9}v-6M${x! - 4} ${y! + 3}a4.5 4.5 0 0 1-2-7 5 5 0 0 1 5-5 5 5 0 0 1 7 3 5 5 0 0 1 0 9z`} fill="var(--color-slate)" />
      ))}
    </g>
  );
}

function Legend() {
  return (
    <ul className="absolute bottom-2 left-3 flex gap-4 text-xs text-ash">
      <li className="flex items-center gap-1.5">
        <span className="h-1.5 w-6 border-y border-water bg-[#22353d]" aria-hidden="true" /> Canal
      </li>
      <li className="flex items-center gap-1.5">
        <span className="h-1.5 w-6 border-y border-[#8d8063]" aria-hidden="true" /> Road
      </li>
    </ul>
  );
}
