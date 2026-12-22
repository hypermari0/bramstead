import { revalidateTag } from "next/cache";
import { refuseWithoutSecret } from "@/lib/secret";
import { TOWN_TAG } from "@/lib/town-source";

/** The worker calls this after each tick, so the site reads the database only when something changed. */
export async function POST(request: Request): Promise<Response> {
  const refusal = refuseWithoutSecret(request);
  if (refusal) return refusal;
  revalidateTag(TOWN_TAG, { expire: 0 });
  return Response.json({ refreshed: true });
}
