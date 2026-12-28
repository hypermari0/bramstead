"use client";

import { useEffect, useRef, useState, type Ref } from "react";
import { isTavernNight, phaseOfTick } from "@/lib/sim/calendar";
import { AgentPortrait } from "./AgentPortrait";
import { TownScene, type Hit } from "./town3d/TownScene";
import { useTown } from "./TownProvider";

/**
 * The town as a lamplit diorama. three.js does the drawing; this component
 * only hands it the town's moving parts and passes clicks back to the page.
 */
export default function TownMap3D({ onFailure }: { onFailure: () => void }) {
  const { snapshot, agents: byId, locations, selectedAgentId, selectAgent, place, setPlace } = useTown();
  const host = useRef<HTMLDivElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<Hit | null>(null);
  const scene = useRef<TownScene | null>(null);
  const { agents, tick } = snapshot.state;
  const phase = phaseOfTick(tick);
  const night = isTavernNight(tick);
  const gathered = agents.filter((agent) => agent.locationId === "tavern").length;

  // The scene is built once; its callbacks always reach the latest state.
  const latest = useRef({ selectAgent, setPlace, place, onFailure, geography: snapshot.locations });
  useEffect(() => {
    latest.current = { ...latest.current, selectAgent, setPlace, place, onFailure };
  });

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let created: TownScene;
    try {
      created = new TownScene(element, latest.current.geography, {
        selectAgent: (id) => latest.current.selectAgent(id),
        selectPlace: (id) => latest.current.setPlace(latest.current.place === id ? null : id),
        fail: () => latest.current.onFailure(),
        hover: setHovered,
      });
    } catch (error) {
      console.warn("The 3D view could not start; showing the survey sheet instead.", error);
      latest.current.onFailure();
      return;
    }
    created.attachTooltip(tooltip.current);
    scene.current = created;
    return () => {
      scene.current = null;
      created.dispose();
    };
  }, []);

  useEffect(() => scene.current?.setAgents(agents, selectedAgentId), [agents, selectedAgentId]);
  useEffect(() => scene.current?.setPlace(place), [place]);
  useEffect(() => scene.current?.setPhase(phase), [phase]);

  return (
    <div className="relative aspect-[4/5] w-full overflow-hidden bg-[#14191e] select-none md:aspect-[1000/640]" data-phase={phase}>
      <div ref={host} className="absolute inset-0" />
      <HoverCard ref={tooltip} hit={hovered} byId={byId} locations={locations} />

      {night && (
        <p className="pointer-events-none absolute top-3 left-3 rounded-sm border border-seam bg-slate/90 px-2.5 py-1 text-xs text-linen">
          Night at the Red Lion
          {/* A phone has no room for the rest beside the digest button. */}
          <span className="sr-only md:not-sr-only">
            <span aria-hidden="true"> · </span>
            <span className="sr-only">, </span>
            {gathered} of {agents.length} gathered, works and market shut
          </span>
        </p>
      )}

      <div className="pointer-events-none absolute inset-x-3 bottom-2 flex items-end justify-between gap-3">
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ash">
          <li className="flex items-center gap-1.5">
            <span className="h-1.5 w-6 border-y border-water bg-[#22353d]" aria-hidden="true" /> Canal
          </li>
          <li className="flex items-center gap-1.5">
            <span className="h-1.5 w-6 border-y border-[#8d8063]" aria-hidden="true" /> Road
          </li>
          <li className="hidden md:block">Drag to turn · scroll to zoom · right-drag to pan</li>
        </ul>
        <button
          type="button"
          onClick={() => scene.current?.resetView()}
          className="pointer-events-auto rounded-sm border border-seam bg-slate/90 px-2.5 py-1 text-xs text-linen hover:bg-lift"
        >
          Reset view
        </button>
      </div>

      {/* The figures are drawn, not written: keyboard and screen-reader users choose people here. */}
      <div className="sr-only focus-within:not-sr-only focus-within:absolute focus-within:top-3 focus-within:left-3 focus-within:z-20 focus-within:max-h-[70%] focus-within:overflow-y-auto focus-within:rounded-sm focus-within:border focus-within:border-seam focus-within:bg-night/95 focus-within:p-2">
        <p className="px-1 pb-1 text-xs text-ash">People in the town</p>
        <ul>
          {agents.map((agent) => (
            <li key={agent.id}>
              <button
                type="button"
                onClick={() => selectAgent(agent.id)}
                className="w-full rounded-sm px-1 py-0.5 text-left text-sm hover:bg-lift"
              >
                {agent.name}, {agent.profession}, at {locations.get(agent.locationId)?.name ?? agent.locationId}
                {agent.status === "bankrupt" ? ", bankrupt" : ""}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Who or what is under the pointer: for a person, their portrait beside their figure's name and trade. */
function HoverCard({
  ref,
  hit,
  byId,
  locations,
}: {
  ref: Ref<HTMLDivElement>;
  hit: Hit | null;
  byId: ReturnType<typeof useTown>["agents"];
  locations: ReturnType<typeof useTown>["locations"];
}) {
  const agent = hit?.agentId ? byId.get(hit.agentId) : undefined;
  const place = hit?.placeId ? locations.get(hit.placeId) : undefined;
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={`pointer-events-none absolute top-0 left-0 z-10 w-max max-w-64 rounded-sm border border-seam bg-night/95 shadow-lg shadow-black/50 ${
        agent || place ? "" : "invisible"
      }`}
    >
      {agent ? (
        <div className="flex items-center gap-2.5 py-1.5 pr-3 pl-1.5">
          <AgentPortrait agent={agent} size="xl" />
          <div className="min-w-0 text-xs">
            <p className="font-serif text-sm text-linen">{agent.name}</p>
            <p className="text-ash">{agent.profession}</p>
            {agent.status === "bankrupt" ? <p className="text-rust">Bankrupt</p> : null}
            <p className="mt-0.5 text-[0.6875rem] text-ash/80">Click to read their dossier</p>
          </div>
        </div>
      ) : place ? (
        <div className="px-2 py-1 text-xs">
          <p className="font-serif text-sm text-linen">{place.name}</p>
          <p className="text-ash">{place.trade} · click to follow its news</p>
        </div>
      ) : null}
    </div>
  );
}
