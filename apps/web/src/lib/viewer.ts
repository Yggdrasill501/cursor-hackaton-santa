import { VIEWER_KEY_HEADER } from "@repo/contract";

/**
 * Calls an apps/api viewer endpoint (real values) with VIEWER_SECRET.
 * Server only: imported by route handlers so the key never reaches the browser.
 */
export async function viewerFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  // On Vercel the web service binding injects API_URL. Do not set it in the
  // project environment; a project value would hide the binding.
  const base = process.env.API_URL;
  const key = process.env.VIEWER_SECRET;
  if (!base || !key) {
    return Response.json(
      { error: "API_URL or VIEWER_SECRET is not set" },
      { status: 503 },
    );
  }
  try {
    const res = await fetch(new URL(path, base), {
      ...init,
      headers: { "content-type": "application/json", [VIEWER_KEY_HEADER]: key },
      cache: "no-store",
    });
    return new Response(await res.text(), {
      status: res.status,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
    });
  } catch {
    return Response.json({ error: "apps/api is unreachable" }, { status: 502 });
  }
}
