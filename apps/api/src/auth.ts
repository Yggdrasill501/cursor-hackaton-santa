import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";

function digest(s: string): Buffer {
  return createHash("sha256").update(s).digest();
}

/** Constant-time comparison; hashing first hides the secret's length too. */
export function keyMatches(given: string, expected: string): boolean {
  return timingSafeEqual(digest(given), digest(expected));
}

/** preHandler: 503 if the secret is not configured, 401 if the header is missing or wrong. */
export function requireKey(header: string, envName: string) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const expected = process.env[envName];
    if (!expected) {
      return reply.code(503).send({ error: `${envName} is not set` });
    }
    const given = request.headers[header];
    if (typeof given !== "string" || !keyMatches(given, expected)) {
      return reply.code(401).send({ error: "unauthorized" });
    }
  };
}
