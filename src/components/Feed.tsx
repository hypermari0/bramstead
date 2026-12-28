"use client";

import { useState } from "react";
import { EXPERIMENT_PAUSED } from "@/lib/pause";
import { dateLabel, dayOfTick, phaseOfTick } from "@/lib/sim/calendar";
import type { EventType, LocationId, TownEvent } from "@/lib/sim/types";
import { AgentPortrait } from "./AgentPortrait";
import { useTown } from "./TownProvider";

const FILTERS: { id: string; label: string; types: EventType[] | null }[] = [
  { id: "all", label: "Everything", types: null },
  { id: "talk", label: "Talk and rumour", types: ["talk", "rumour"] },
  { id: "trade", label: "Trade", types: ["trade", "deal", "matter"] },
  { id: "work", label: "Work", types: ["produce"] },
  { id: "credit", label: "Debt and ruin", types: ["loan", "repayment", "bankruptcy", "discharge"] },
  { id: "bonds", label: "Friends and rivals", types: ["alliance", "rivalry"] },
  { id: "news", label: "Prices and tidings", types: ["price_swing", "town"] },
  { id: "coming", label: "Coming and going", types: ["move", "rest", "refused"] },
];

const NOTABLE: EventType[] = ["bankruptcy", "alliance", "rivalry", "price_swing", "town", "discharge"];
const QUIET: EventType[] = ["move", "rest"];
const SHOWN = 120;

export function Feed() {
  const { snapshot, place, setPlace } = useTown();
  const [filterId, setFilterId] = useState("all");
  const filter = FILTERS.find((candidate) => candidate.id === filterId)!;

  const events = snapshot.state.events
    .filter((event) => (filter.types === null || filter.types.includes(event.type)) && (place === null || event.locationId === place))
    .slice(-SHOWN)
    .reverse();

  const groups: { tick: number; events: TownEvent[] }[] = [];
  for (const event of events) {
    const last = groups.at(-1);
    if (last?.tick === event.tick) last.events.push(event);
    else groups.push({ tick: event.tick, events: [event] });
  }

  const control = "w-full rounded-sm border border-seam bg-lift px-2.5 py-1.5 text-sm text-linen";
  return (
    <section
      aria-labelledby="feed-heading"
      className="flex max-h-[44rem] flex-col rounded-sm border border-seam bg-slate lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)]"
    >
      <div className="border-b border-seam px-4 pt-3 pb-4">
        <h2 id="feed-heading" className="font-serif text-xl">
          Activity and rumour
        </h2>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label>
            <span className="sr-only">Kind of event</span>
            <select className={control} value={filterId} onChange={(event) => setFilterId(event.target.value)}>
              {FILTERS.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Place</span>
            <select
              className={control}
              value={place ?? ""}
              onChange={(event) => setPlace((event.target.value || null) as LocationId | null)}
            >
              <option value="">The whole town</option>
              {snapshot.locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.shortName}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4" tabIndex={0} role="group" aria-label="Events, newest first">
        {groups.length === 0 && (
          <p className="py-8 text-ash">
            Nothing of this kind has happened lately{place ? " at this place" : ""}.{" "}
            {EXPERIMENT_PAUSED
              ? "The town is paused, so no new events will appear."
              : "New events appear here as the town goes about its day."}
          </p>
        )}
        {groups.map((group) => (
          <div key={group.tick} className="arrival">
            <h3 className="sticky top-0 bg-slate pt-3 pb-1 text-xs text-ash">
              {group.tick === 0
                ? "Before the bell"
                : `${phaseOfTick(group.tick)}, ${dateLabel(dayOfTick(group.tick)).replace(/ \d{4}$/, "")}`}
            </h3>
            <ul>
              {group.events.map((event) => (
                <FeedItem key={event.id} event={event} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

function FeedItem({ event }: { event: TownEvent }) {
  const { agents, locations, selectAgent } = useTown();
  const agent = event.agentId ? agents.get(event.agentId) : undefined;
  const target = event.targetId ? agents.get(event.targetId) : undefined;
  const about = typeof event.data.aboutId === "string" ? agents.get(event.data.aboutId) : undefined;
  const place = event.locationId ? locations.get(event.locationId) : undefined;
  const spoken = typeof event.data.message === "string" ? event.data.message : null;

  return (
    <li className="flex gap-2.5 border-b border-seam/50 py-2 last:border-0">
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
        {spoken && agent && target ? (
          <>
            <p className="text-ash">
              <span className="text-linen">{agent.name}</span> to {target.name}
              {about && <>, about {about.name}</>}
            </p>
            <p className={`mt-0.5 font-serif text-base leading-snug ${event.data.tone === "hostile" ? "text-rust" : ""}`}>
              “{spoken}”
            </p>
          </>
        ) : (
          <p
            className={
              NOTABLE.includes(event.type)
                ? "font-serif text-base leading-snug text-ember"
                : QUIET.includes(event.type)
                  ? "text-ash"
                  : ""
            }
          >
            {event.summary}
          </p>
        )}
        {place && event.type !== "move" && event.type !== "rest" && (
          <p className="mt-0.5 text-xs text-ash">{place.shortName}</p>
        )}
      </div>
    </li>
  );
}
