import { isToken, type RevealRequest, type Token } from "@repo/contract";
import { viewerFetch } from "@/lib/viewer";

export async function POST(request: Request) {
  const body = (await request
    .json()
    .catch(() => null)) as Partial<RevealRequest> | null;
  const tokens = (Array.isArray(body?.tokens) ? body.tokens : []).filter(
    (t): t is Token => typeof t === "string" && isToken(t),
  );
  if (tokens.length === 0) {
    return Response.json(
      { error: "tokens must be a non-empty list of tokens" },
      { status: 400 },
    );
  }
  const payload: RevealRequest = { tokens };
  return viewerFetch("/reveal", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
