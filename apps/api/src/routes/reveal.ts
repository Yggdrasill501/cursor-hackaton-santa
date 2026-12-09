import {
  isToken,
  VIEWER_KEY_HEADER,
  type RevealResponse,
  type Token,
} from "@repo/contract";
import { db } from "@repo/db";
import type { FastifyInstance } from "fastify";
import { requireKey } from "../auth";
import { reveal } from "../vault";

const MAX_TOKENS = 100;

/** Santa's viewer turns tokens back into real values. Writes no event and logs nothing about them. */
export function registerReveal(app: FastifyInstance): void {
  app.post(
    "/reveal",
    { preHandler: requireKey(VIEWER_KEY_HEADER, "VIEWER_SECRET") },
    async (request, reply) => {
      const body = request.body as { tokens?: unknown } | null;
      const tokens = body?.tokens;
      if (
        !Array.isArray(tokens) ||
        tokens.length === 0 ||
        tokens.length > MAX_TOKENS ||
        !tokens.every((t): t is Token => typeof t === "string" && isToken(t))
      ) {
        return reply.code(400).send({
          error: `tokens must be a non-empty array of at most ${MAX_TOKENS} tokens`,
        });
      }
      const response: RevealResponse = { values: await reveal(db, tokens) };
      return reply.header("cache-control", "no-store").send(response);
    },
  );
}
