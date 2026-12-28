"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { EXPERIMENT_PAUSED } from "@/lib/pause";
import { runMockTick } from "@/lib/sim/simulate";
import type { Agent, Location, LocationId } from "@/lib/sim/types";
import type { TownSnapshot } from "@/lib/db/town";
import type { InitialTown, Source } from "@/lib/town-source";

const DEMO_TICK_MS = 7_000;
const LIVE_POLL_MS = 60_000;

export type Connection = "demo" | "live" | "lost" | "paused";

interface TownContext {
  snapshot: TownSnapshot;
  source: Source;
  connection: Connection;
  agents: Map<string, Agent>;
  locations: Map<LocationId, Location>;
  selectedAgentId: string | null;
  selectAgent: (id: string | null) => void;
  place: LocationId | null;
  setPlace: (id: LocationId | null) => void;
}

const Context = createContext<TownContext | null>(null);

export function useTown(): TownContext {
  const value = useContext(Context);
  if (!value) throw new Error("useTown must be used inside TownProvider");
  return value;
}

export function TownProvider({ initial, children }: { initial: InitialTown; children: ReactNode }) {
  const { source } = initial;
  const isLive = source.kind === "live";
  const [snapshot, setSnapshot] = useState(initial.snapshot);
  const [connection, setConnection] = useState<Connection>(!isLive ? "demo" : EXPERIMENT_PAUSED ? "paused" : "live");
  const [selectedAgentId, selectAgent] = useState<string | null>(null);
  const [place, setPlace] = useState<LocationId | null>(null);

  useEffect(() => {
    if (isLive || EXPERIMENT_PAUSED) return;
    const timer = setInterval(() => {
      setSnapshot((current) => ({ ...current, state: runMockTick(current.state).state }));
    }, DEMO_TICK_MS);
    return () => clearInterval(timer);
  }, [isLive]);

  useEffect(() => {
    if (!isLive) return;
    const request = new AbortController();
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const response = await fetch("/api/town", { signal: request.signal });
        if (!response.ok) throw new Error(`The town answered ${response.status}`);
        const next = (await response.json()) as TownSnapshot;
        // A slow answer must never replace a newer one.
        setSnapshot((current) => (next.state.tick >= current.state.tick ? next : current));
        if (!EXPERIMENT_PAUSED) setConnection("live");
      } catch {
        if (!request.signal.aborted && !EXPERIMENT_PAUSED) setConnection("lost");
      }
    };
    // The page itself may have been cached before the latest tick.
    void refresh();
    // A paused town does not change, so one look is enough.
    if (EXPERIMENT_PAUSED) return () => request.abort();
    const timer = setInterval(() => void refresh(), LIVE_POLL_MS);
    const onVisible = () => void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      request.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isLive]);

  const agents = useMemo(
    () => new Map(snapshot.state.agents.map((agent) => [agent.id, agent])),
    [snapshot.state.agents],
  );
  const locations = useMemo(
    () => new Map(snapshot.locations.map((location) => [location.id, location])),
    [snapshot.locations],
  );
  const select = useCallback((id: string | null) => selectAgent(id), []);

  const value = useMemo<TownContext>(
    () => ({
      snapshot,
      source,
      connection,
      agents,
      locations,
      selectedAgentId,
      selectAgent: select,
      place,
      setPlace,
    }),
    [snapshot, source, connection, agents, locations, selectedAgentId, select, place],
  );
  return <Context value={value}>{children}</Context>;
}
