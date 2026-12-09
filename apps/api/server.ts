import "./src/env";
import { recoverInterruptedRuns } from "./src/agents/runner";
import { buildApp } from "./src/app";

// Vercel Fastify entry. Named server.ts so detection does not pick src/app.ts,
// which only exports buildApp. Local `src/main.ts` loads this same file.
const port = Number(process.env.PORT ?? process.env.API_PORT ?? 4000);
const host =
  process.env.API_HOST ?? (process.env.PORT ? "0.0.0.0" : "localhost");
const origins = (process.env.API_WEB_ORIGINS ?? "http://localhost:3000").split(
  ",",
);

const app = await buildApp({ logger: true, origins });

// No run survives a restart: in-flight lanes end "failed" rather than stuck "running".
try {
  await recoverInterruptedRuns();
} catch {
  app.log.warn("recoverInterruptedRuns failed (is the database up?)");
}

await app.listen({ port, host });
