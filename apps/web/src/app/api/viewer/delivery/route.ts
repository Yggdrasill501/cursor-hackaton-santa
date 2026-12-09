import { viewerFetch } from "@/lib/viewer";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    request_id?: unknown;
  } | null;
  const id = body?.request_id;
  if (typeof id !== "number" || !Number.isInteger(id) || id < 1) {
    return Response.json(
      { error: "request_id must be a positive integer" },
      { status: 400 },
    );
  }
  return viewerFetch(`/requests/${id}/delivery`);
}
