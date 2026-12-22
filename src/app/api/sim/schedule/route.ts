import { handleSchedule } from "@vercel/schedules";
import { dispatchTick, isStale } from "@/lib/sim/dispatch";

/** Vercel Schedules calls this. The schedule trigger in vercel.json keeps it off the public internet. */
export const POST = handleSchedule(async ({ scheduledAt }) => {
  if (isStale(scheduledAt, new Date())) {
    console.warn(`Skipped a late tick, due at ${scheduledAt.toISOString()}`);
    return;
  }
  await dispatchTick(process.env.GITHUB_DISPATCH_TOKEN);
});
