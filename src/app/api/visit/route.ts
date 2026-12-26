import { after } from "next/server";
import { recordVisit } from "@/lib/db/visits";
import { readVisit, visitDatabase } from "@/lib/visits/visit";

/** Longer than any counted path. */
const MAX_BODY = 64;

/** The body is the path visited. The answer is always the same, and never waits for the database. */
export async function POST(request: Request): Promise<Response> {
  const done = new Response(null, { status: 204 });
  const url = visitDatabase(process.env);
  if (!url || Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return done;
  const visit = readVisit(request.headers, await request.text(), process.env, new Date());
  if (visit) {
    after(async () => {
      try {
        await recordVisit(url, visit);
      } catch (error) {
        console.error("Could not count a visit:", error instanceof Error ? error.message : "unknown error");
      }
    });
  }
  return done;
}
