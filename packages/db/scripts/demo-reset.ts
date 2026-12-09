import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resetDemo } from "../src/demo";
import { db } from "../src/index";

const rootEnv = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

try {
  await resetDemo(db);
  console.log("Demo reset: run data wiped, stock back to seed levels.");
} finally {
  await db.destroy();
}
