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
import { runMockTick } from "@/lib/sim/simulate";
import type { Agent, Location, LocationId } from "@/lib/sim/types";
import type { TownSnapshot } from "@/lib/supabase/town";
import type { InitialTown, Source } from "@/lib/town-source";

const DEMO_TICK_MS = 7_000;
const LIVE_POLL_MS = 30_000;

export type Connection = "demo" | "connecting" | "live" | "lost";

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
  const [connection, setConnection] = useState<Connection>(isLive ? "connecting" : "demo");
  const [selectedAgentId, selectAgent] = useState<string | null>(null);
  const [place, setPlace] = useState<LocationId | null>(null);

  useEffect(() => {
    if (isLive) return;
    const timer = setInterval(() => {
      setSnapshot((current) => ({ ...current, state: runMockTick(current.state).state }));
    }, DEMO_TICK_MS);
    return () => clearInterval(timer);
  }, [isLive]);

  useEffect(() => {
    if (!isLive) return;
    let stopped = false;
    let cleanup = () => {};

    void (async () => {
      const [{ createPublicClient }, { loadTown }] = await Promise.all([
        import("@/lib/supabase/public"),
        import("@/lib/supabase/town"),
      ]);
      if (stopped) return;
      const client = createPublicClient();

      const refresh = async () => {
        try {
          const next = await loadTown(client);
          if (stopped) return;
          // A slow answer must never replace a newer one.
          setSnapshot((current) => (next.state.tick >= current.state.tick ? next : current));
          setConnection("live");
        } catch {
          if (!stopped) setConnection("lost");
        }
      };

      const channel = client
        .channel("town")
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "world_state" }, () => void refresh())
        .subscribe((status) => {
          // Ticks may have passed between the page being served and this moment.
          if (!stopped && status === "SUBSCRIBED") void refresh();
        });
      // Realtime may be unavailable or drop quietly, so the town is also checked on a timer.
      const timer = setInterval(() => void refresh(), LIVE_POLL_MS);
      cleanup = () => {
        clearInterval(timer);
        void client.removeChannel(channel);
      };
    })();

    return () => {
      stopped = true;
      cleanup();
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
