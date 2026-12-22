const WORKFLOW_URL =
  "https://api.github.com/repos/hypermari0/bramstead/actions/workflows/sim-tick.yml/dispatches";

/** Runs can start 15 minutes after their set time on Vercel's free plan. Older ones are a backlog. */
const STALE_AFTER_MS = 30 * 60 * 1000;

/** After an outage, missed runs arrive together. Only a recent one should move the town on. */
export function isStale(scheduledAt: Date, now: Date): boolean {
  return now.getTime() - scheduledAt.getTime() > STALE_AFTER_MS;
}

/** Asks GitHub Actions to play one tick. Resolves once GitHub accepts, not when the tick is saved. */
export async function dispatchTick(token: string | undefined, send: typeof fetch = fetch): Promise<void> {
  if (!token) throw new Error("GITHUB_DISPATCH_TOKEN is not set");
  const response = await send(WORKFLOW_URL, {
    method: "POST",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "user-agent": "tick-scheduler",
      "x-github-api-version": "2022-11-28",
    },
    body: JSON.stringify({ ref: "main" }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`GitHub refused to start the tick: ${response.status} ${(await response.text()).slice(0, 200)}`);
  }
}
