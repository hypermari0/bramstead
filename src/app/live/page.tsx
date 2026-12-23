import type { Metadata } from "next";
import { DailyDigest } from "@/components/DailyDigest";
import { Feed } from "@/components/Feed";
import { Ledger } from "@/components/Ledger";
import { TownMap } from "@/components/TownMap";

export const metadata: Metadata = { title: "Live Town" };

export default function LiveTownPage() {
  return (
    <>
      <h1 className="sr-only">The town of Bramstead</h1>
      <div className="px-4 pt-6 md:px-8">
        <DailyDigest />
      </div>
      <div className="grid gap-6 px-4 pt-6 md:px-8 lg:grid-cols-[minmax(0,1fr)_23rem] lg:grid-rows-[auto_1fr]">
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
    </>
  );
}
