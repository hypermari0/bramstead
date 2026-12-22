import { revalidateTag } from "next/cache";
import { refuseWithoutSecret } from "@/lib/secret";
import { databaseStoreFromEnv } from "@/lib/sim/store";
import { advanceTown, readSimMode } from "@/lib/sim/worker";
import { TOWN_TAG } from "@/lib/town-source";

// Ten agents deciding one after another can take minutes on a local model.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const refusal = refuseWithoutSecret(request);
  if (refusal) return refusal;

  const store = databaseStoreFromEnv(process.env);
  if (!store) return Response.json({ error: "The database is not configured" }, { status: 503 });

  try {
    const { report } = await advanceTown(store, readSimMode(process.env));
    revalidateTag(TOWN_TAG, { expire: 0 });
    return Response.json(report);
  } catch (error) {
    console.error("Tick failed", error);
    return Response.json({ error: "The tick could not be completed" }, { status: 500 });
  }
}
