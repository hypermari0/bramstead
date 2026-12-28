import { handleSchedule } from "@vercel/schedules";
import { EXPERIMENT_PAUSED } from "@/lib/pause";
import { dispatchTick, isStale } from "@/lib/sim/dispatch";

/** Vercel Schedules calls this. The schedule trigger in vercel.json keeps it off the public internet. */
export const POST = handleSchedule(async ({ scheduledAt }) => {
  if (EXPERIMENT_PAUSED) {
    console.warn("The experiment is paused, so no tick was started");
    return;
  }
  if (isStale(scheduledAt, new Date())) {
    console.warn(`Skipped a late tick, due at ${scheduledAt.toISOString()}`);
    return;
  }
  await dispatchTick(process.env.GITHUB_DISPATCH_TOKEN);
});
