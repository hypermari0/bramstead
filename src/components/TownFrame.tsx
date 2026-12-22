import type { ReactNode } from "react";
import { Inspector } from "./Inspector";
import { MarketBar } from "./MarketBar";
import { Masthead } from "./Masthead";

/** What surrounds every view from inside the town: its date, its prices and its people. */
export function TownFrame({ children }: { children: ReactNode }) {
  return (
    <>
      <Masthead />
      <MarketBar />
      <main className="mb-12">{children}</main>
      <Inspector />
    </>
  );
}
