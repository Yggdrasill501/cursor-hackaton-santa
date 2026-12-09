import cors from "@fastify/cors";
import type { Health } from "@repo/contract";
import { db, sql } from "@repo/db";
import Fastify, { type FastifyInstance } from "fastify";
import { startRequest as startRequestDefault } from "./agents/runner";
import { registerDelivery } from "./executor/delivery-route";
import { registerIntake } from "./routes/intake";
import { registerRead } from "./routes/read";
import { registerReveal } from "./routes/reveal";

export interface AppOptions {
  logger?: boolean;
  origins?: string[];
  /** Called after an intake commits. Swapped out in tests. */
  startRequest?: (requestId: number) => void;
}

/**
 * Fastify never logs request bodies, and our error handler never echoes them: /intake carries
 * raw letters and /reveal and /requests/:id/delivery return real values.
 */
export async function buildApp(
  opts: AppOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false });
  await app.register(cors, {
    origin: opts.origins ?? ["http://localhost:3000"],
  });

  app.addHook("onSend", async (request, reply) => {
    if (request.method === "GET") reply.header("cache-control", "no-store");
  });
  app.setErrorHandler(async (err, request, reply) => {
    const status = (err as { statusCode?: number }).statusCode;
    const code = (err as { code?: unknown }).code;
    if (
      err instanceof SyntaxError ||
      (typeof code === "string" && code.startsWith("FST_ERR_CTP"))
    ) {
      // Body parse errors can quote a piece of the body (a raw letter on /intake).
      return reply.code(status && status < 500 ? status : 400).send({
        error: "invalid body",
      });
    }
    if (status && status < 500) {
      // Other 4xx messages (BadQuery, not found) never quote the body.
      return reply.code(status).send({ error: (err as Error).message });
    }
    request.log.error({ route: request.routeOptions.url }, "request failed");
    return reply.code(500).send({ error: "internal error" });
  });

  app.get("/health", { logLevel: "warn" }, async (_request, reply) => {
    let database = false;
    try {
      await sql`select 1`.execute(db);
      database = true;
    } catch {
      // Reported in the body; the service itself is up.
    }
    const body: Health = { ok: true, database };
    return reply.code(database ? 200 : 503).send(body);
  });

  registerIntake(app, opts.startRequest ?? startRequestDefault);
  registerReveal(app);
  registerRead(app);
  registerDelivery(app);
  return app;
}
