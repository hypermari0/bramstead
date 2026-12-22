/** Compares every character, so the time taken says nothing about where a guess went wrong. */
function sameSecret(given: string, expected: string): boolean {
  let difference = given.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) {
    difference |= (given.charCodeAt(i) || 0) ^ expected.charCodeAt(i);
  }
  return difference === 0;
}

/** Returns a refusal unless the request carries SIM_API_SECRET, or null when it may proceed. */
export function refuseWithoutSecret(request: Request): Response | null {
  const secret = process.env.SIM_API_SECRET;
  if (!secret) return Response.json({ error: "This route is disabled" }, { status: 503 });
  const given = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  return sameSecret(given, secret) ? null : Response.json({ error: "Unauthorized" }, { status: 401 });
}
