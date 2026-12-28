import type { Metadata } from "next";
import { Feed } from "@/components/Feed";
import { Ledger } from "@/components/Ledger";
import { TownMap } from "@/components/TownMap";
import { EXPERIMENT_PAUSED } from "@/lib/pause";

export const metadata: Metadata = { title: EXPERIMENT_PAUSED ? "The Town" : "Live Town" };

export default function LiveTownPage() {
  return (
    <div className="grid gap-6 px-4 pt-6 md:px-8 lg:grid-cols-[minmax(0,1fr)_23rem] lg:grid-rows-[auto_1fr]">
      <h1 className="sr-only">The town of Bramstead</h1>
      <div className="min-w-0">
        <TownMap />
      </div>
      <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <Feed />
      </div>
      <div className="min-w-0">
        <Ledger />
      </div>
    </div>
  );
}
