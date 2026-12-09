import "./env";
import { recoverInterruptedRuns } from "./agents/runner";
import { buildApp } from "./app";

const port = Number(process.env.API_PORT ?? 4000);
const host = process.env.API_HOST ?? "localhost";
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
