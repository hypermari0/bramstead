"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { dayOfTick, phaseOfTick } from "@/lib/sim/calendar";
import { netWorth } from "@/lib/sim/engine";
import { formatMoney } from "@/lib/sim/money";
import { RESOURCES, type Agent, type Thought } from "@/lib/sim/types";
import { AgentPortrait } from "./AgentPortrait";
import { GoodGlyph } from "./glyphs";
import { useTown } from "./TownProvider";

export function Inspector() {
  const { agents, selectedAgentId, selectAgent } = useTown();
  const agent = selectedAgentId ? agents.get(selectedAgentId) : undefined;
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const open = agent !== undefined;

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") selectAgent(null);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      opener.current?.focus({ preventScroll: true });
    };
  }, [open, selectAgent]);

  useEffect(() => {
    if (!selectedAgentId) return;
    panel.current?.scrollTo({ top: 0 });
    panel.current?.focus({ preventScroll: true });
  }, [selectedAgentId]);

  if (!agent) return null;
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label={`About ${agent.name}`}
      className="drawer fixed inset-y-0 right-0 z-20 w-full overflow-y-auto overscroll-contain border-l border-seam bg-slate shadow-2xl shadow-black/60 outline-none sm:w-[26rem]"
    >
      <Dossier agent={agent} />
    </aside>
  );
}

function Dossier({ agent }: { agent: Agent }) {
  const { snapshot, locations, selectAgent } = useTown();
  const { state } = snapshot;
  const worth = netWorth(agent, state);
  const thoughts = [...agent.thoughts].reverse();
  const [latest, ...earlier] = thoughts;

  return (
    <>
      <div className="sticky top-0 z-10 flex items-start gap-3 border-b border-seam bg-slate px-5 py-4">
        <AgentPortrait agent={agent} size="xl" />
        <div className="min-w-0 flex-1">
          <h2 className="font-serif text-2xl leading-tight">{agent.name}</h2>
          <p className="text-sm text-ash">
            {agent.profession}, at the {locations.get(agent.locationId)?.shortName}
          </p>
        </div>
        <button
          type="button"
          onClick={() => selectAgent(null)}
          className="-mr-2 rounded-sm px-2 py-1 text-sm text-ash hover:bg-lift hover:text-linen"
        >
          Close
        </button>
      </div>

      <div className="space-y-7 px-5 py-5">
        {agent.status === "bankrupt" && agent.dischargeTick !== null && (
          <p className="border border-dashed border-rust px-3 py-2 text-sm text-rust">
            Bankrupt. May trade again on day {dayOfTick(agent.dischargeTick)}, in the {phaseOfTick(agent.dischargeTick).toLowerCase()}.
          </p>
        )}

        {latest && (
          <blockquote>
            <p className="font-serif text-xl leading-snug text-balance">“{latest.text}”</p>
            <footer className="mt-1.5 text-xs text-ash">Private thought, {when(latest)}</footer>
          </blockquote>
        )}

        {agent.intention && (
          <p className="border-l-2 border-brass pl-3 text-sm">
            <span className="text-ash">Has set out to: </span>
            {agent.intention.goal}
          </p>
        )}

        <Block title="Means">
          <dl className="grid grid-cols-3 gap-4">
            <Figure label="Money" value={formatMoney(agent.pounds)} />
            <Figure label="Debt" value={agent.debt > 0 ? formatMoney(agent.debt) : "none"} />
            <Figure label="Net worth" value={formatMoney(worth)} bad={worth < 0} />
          </dl>
          <Meter label="Credit used" value={agent.debt} max={agent.creditLimit} text={`${formatMoney(agent.debt)} of ${formatMoney(agent.creditLimit)}`} warn={agent.debt > agent.creditLimit * 0.75} />
          <Meter label="Energy" value={agent.energy} max={100} text={`${agent.energy} of 100`} warn={agent.energy < 25} />
          {agent.bankruptcies > 0 && (
            <p className="mt-3 text-sm text-ash">
              Declared bankrupt {["once", "twice"][agent.bankruptcies - 1] ?? `${agent.bankruptcies} times`}.
            </p>
          )}
        </Block>

        <Block title="Goods in hand">
          <ul className="grid grid-cols-4 gap-2">
            {RESOURCES.map((resource) => (
              <li key={resource} className={`rounded-sm bg-lift px-2 py-2 text-center ${agent.inventory[resource] === 0 ? "text-ash" : ""}`}>
                <GoodGlyph resource={resource} className="mx-auto size-5 text-brass" />
                <span className="block font-mono text-lg leading-tight">{agent.inventory[resource]}</span>
                <span className="text-xs text-ash capitalize">{resource}</span>
              </li>
            ))}
          </ul>
        </Block>

        <Block title="Character">
          <p>{agent.bio}</p>
          <p className="mt-2 text-sm text-ash">{agent.personality.join(", ")}.</p>
        </Block>

        <Relationships agent={agent} />

        {(agent.memories ?? []).length > 0 && (
          <Block title="Remembers">
            <ul className="space-y-1.5 text-sm">
              {[...(agent.memories ?? [])].reverse().map((note) => (
                <li key={`${note.tick}-${note.agentId}-${note.summary}`}>
                  <span className="text-ash capitalize">{note.kind}, day {note.day}: </span>
                  {note.summary}
                </li>
              ))}
            </ul>
          </Block>
        )}

        <Block title="Lately did">
          <Entries items={[...agent.recentActions].reverse()} empty="Nothing yet." strip={agent.name} />
        </Block>
        {earlier.length > 0 && (
          <Block title="Lately thought">
            <Entries items={earlier} empty="" />
          </Block>
        )}
      </div>
    </>
  );
}

function when(entry: Thought): string {
  return entry.tick === 0 ? "before the bell" : `${phaseOfTick(entry.tick).toLowerCase()} of day ${dayOfTick(entry.tick)}`;
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 border-b border-seam pb-1 font-serif text-lg">{title}</h3>
      {children}
    </section>
  );
}

function Figure({ label, value, bad = false }: { label: string; value: string; bad?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-ash">{label}</dt>
      <dd className={`font-mono whitespace-nowrap ${bad ? "text-rust" : ""}`}>{value}</dd>
    </div>
  );
}

function Meter({ label, value, max, text, warn }: { label: string; value: number; max: number; text: string; warn: boolean }) {
  const share = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="mt-3">
      <p className="flex justify-between text-xs text-ash">
        <span>{label}</span>
        <span className={warn ? "text-rust" : ""}>{text}</span>
      </p>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-lift" aria-hidden="true">
        <div className={`h-full rounded-full ${warn ? "bg-rust" : "bg-brass"}`} style={{ width: `${share}%` }} />
      </div>
    </div>
  );
}

function Relationships({ agent }: { agent: Agent }) {
  const { agents, snapshot, selectAgent } = useTown();
  const known = Object.entries(agent.relationships)
    .filter(([, regard]) => Math.abs(regard) >= 3)
    .sort((a, b) => b[1] - a[1]);

  return (
    <Block title="Regard for others">
      {known.length === 0 && <p className="text-ash">Has not yet made up their mind about anyone.</p>}
      <ul className="space-y-1.5">
        {known.map(([id, regard]) => {
          const other = agents.get(id);
          if (!other) return null;
          const bond = snapshot.state.bonds.find(
            (b) => (b.a === agent.id && b.b === id) || (b.b === agent.id && b.a === id),
          );
          return (
            <li key={id} className="grid grid-cols-[1fr_7rem_2.25rem] items-center gap-2 text-sm">
              <button type="button" onClick={() => selectAgent(id)} className="flex min-w-0 items-center gap-2 text-left hover:text-ember">
                <AgentPortrait agent={other} size="sm" />
                <span className="truncate">
                  {other.name}
                  {bond && (
                    <span className={bond.kind === "alliance" ? "text-moss" : "text-rust"}>
                      {bond.kind === "alliance" ? ", ally" : ", rival"}
                    </span>
                  )}
                </span>
              </button>
              <span className="relative h-1.5 rounded-full bg-lift" aria-hidden="true">
                <span className="absolute top-[-3px] left-1/2 h-3 w-px bg-ash" />
                <span
                  className={`absolute h-full rounded-full ${regard > 0 ? "left-1/2 bg-moss" : "right-1/2 bg-rust"}`}
                  style={{ width: `${Math.abs(regard) / 2}%` }}
                />
              </span>
              <span className="text-right font-mono text-xs">{regard > 0 ? `+${regard}` : regard}</span>
            </li>
          );
        })}
      </ul>
    </Block>
  );
}

function Entries({ items, empty, strip }: { items: Thought[]; empty: string; strip?: string }) {
  if (items.length === 0) return <p className="text-ash">{empty}</p>;
  return (
    <ol className="space-y-2 text-sm leading-snug">
      {items.map((item, i) => {
        const text = strip && item.text.startsWith(`${strip} `) ? item.text.slice(strip.length + 1) : item.text;
        return (
          <li key={`${item.tick}-${i}`}>
            {text[0]?.toUpperCase()}
            {text.slice(1)}
            <span className="block text-xs text-ash">{when(item)}</span>
          </li>
        );
      })}
    </ol>
  );
}
