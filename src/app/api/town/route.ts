import { connection } from "next/server";
import { getLiveTown } from "@/lib/town-source";

/** The public, read-only view of the town that open pages poll. */
export async function GET(): Promise<Response> {
  await connection();
  try {
    const town = await getLiveTown();
    if (!town) return Response.json({ error: "No live town" }, { status: 404 });
    return Response.json(town, {
      headers: { "cache-control": "public, max-age=0, s-maxage=20, stale-while-revalidate=40" },
    });
  } catch (error) {
    console.error("Could not read the town", error);
    return Response.json({ error: "The town could not be read" }, { status: 503 });
  }
}
