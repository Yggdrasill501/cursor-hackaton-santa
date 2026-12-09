import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// One .env at the repository root. Variables already set in the environment win.
const rootEnv = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}
