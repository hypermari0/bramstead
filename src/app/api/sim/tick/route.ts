import { supabaseStoreFromEnv } from "@/lib/sim/store";
import { advanceTown, readSimMode } from "@/lib/sim/worker";

// Ten agents deciding one after another can take minutes on a local model.
export const maxDuration = 300;

/** Compares every character, so the time taken says nothing about where a guess went wrong. */
function sameSecret(given: string, expected: string): boolean {
  let difference = given.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) {
    difference |= (given.charCodeAt(i) || 0) ^ expected.charCodeAt(i);
  }
  return difference === 0;
}

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.SIM_API_SECRET;
  if (!secret) return Response.json({ error: "This route is disabled" }, { status: 503 });

  const given = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  if (!sameSecret(given, secret)) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const store = supabaseStoreFromEnv(process.env);
  if (!store) return Response.json({ error: "Supabase is not configured" }, { status: 503 });

  try {
    const { report } = await advanceTown(store, readSimMode(process.env));
    return Response.json(report);
  } catch (error) {
    console.error("Tick failed", error);
    return Response.json({ error: "The tick could not be completed" }, { status: 500 });
  }
}
