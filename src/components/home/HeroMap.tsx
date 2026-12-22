"use client";

import { phaseOfTick } from "@/lib/sim/calendar";
import { SurveyDrawing } from "../TownMap";
import { useTown } from "../TownProvider";

/** The town as it stands now. Its windows are lit in the evening, as on the live map. */
export function HeroMap() {
  const { state, locations } = useTown().snapshot;
  return (
    <div
      className="survey relative aspect-[1000/640] w-full overflow-hidden rounded-sm border border-seam bg-slate"
      data-phase={phaseOfTick(state.tick)}
    >
      <SurveyDrawing locations={locations} />
    </div>
  );
}
