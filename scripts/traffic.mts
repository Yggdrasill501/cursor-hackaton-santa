// Background letters through the real pipeline (specs/seed-and-traffic): real vault, real agents
// (every lane on GPT-6 Luna), real executor. They only skip the camera.
//   pnpm traffic            (API_URL and INTAKE_SECRET from the root .env)
//
// Rules: only seeded children and cities (so the live letter keeps [[CHILD_7]] / [[CITY_5]] /
// [[ADDRESS_1]]), never the robot army, only well-stocked items, one naughty letter, no addresses.
import { existsSync } from "node:fs";

const rootEnv = new URL("../.env", import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const API = (process.env.API_URL || "http://localhost:4000").replace(
  /\/+$/,
  "",
);
const KEY = process.env.INTAKE_SECRET ?? "";
const PAUSE_MS = 3000;

type Letter = {
  text: string;
  children: string[];
  city: string;
  age_band: string;
  wish: string;
};

const LETTERS: Letter[] = [
  {
    text: "Dear Santa, I am Aino from Plzeň and I am 5. I fed the birds all winter. Could I have a plush reindeer?",
    children: ["Aino"],
    city: "Plzeň",
    age_band: "0-5",
    wish: "plush reindeer",
  },
  {
    text: "Dear Santa, my name is Jakub, I live in Brno and I am 7. I helped my grandma carry her shopping. Please can I have a picture book about space?",
    children: ["Jakub"],
    city: "Brno",
    age_band: "6-8",
    wish: "picture book",
  },
  {
    text: "Dear Santa, I am Sofie from Ostrava, I am 9. I taught Matěj to ride a scooter. I would love a paint set.",
    children: ["Sofie", "Matěj"],
    city: "Ostrava",
    age_band: "9-12",
    wish: "paint set",
  },
  {
    text: "Dear Santa, this is Vojtěch from Olomouc. I am 8. I hid my sister's homework and laughed about it. I want a lego set.",
    children: ["Vojtěch"],
    city: "Olomouc",
    age_band: "6-8",
    wish: "lego set",
  },
  {
    text: "Dear Santa, I am Eliška from Brno and I am 4. I shared my biscuits at nursery. A plush reindeer please!",
    children: ["Eliška"],
    city: "Brno",
    age_band: "0-5",
    wish: "plush reindeer",
  },
  {
    text: "Dear Santa, my name is Matěj, I live in Ostrava, I am 10. I walked our neighbour's dog every day. Could I have a paint set?",
    children: ["Matěj"],
    city: "Ostrava",
    age_band: "9-12",
    wish: "paint set",
  },
  {
    text: "Dear Santa, I am Aino and I live in Brno now. I am 6. I tidied my room without being asked. I would like a picture book.",
    children: ["Aino"],
    city: "Brno",
    age_band: "6-8",
    wish: "picture book",
  },
  {
    text: "Dear Santa, Jakub again from Plzeň, I am 7. I read stories to my little brother. Please bring a lego set.",
    children: ["Jakub"],
    city: "Plzeň",
    age_band: "6-8",
    wish: "lego set",
  },
  {
    text: "Dear Santa, I am Sofie from Olomouc. I am 11. I planted a tree with my class. A picture book would be lovely.",
    children: ["Sofie"],
    city: "Olomouc",
    age_band: "9-12",
    wish: "picture book",
  },
  {
    text: "Dear Santa, I am Eliška from Plzeň, I am 5. I gave my plush reindeer to Vojtěch when he was sad. Another plush reindeer please?",
    children: ["Eliška", "Vojtěch"],
    city: "Plzeň",
    age_band: "0-5",
    wish: "plush reindeer",
  },
];

type Entity = {
  text: string;
  type: "CHILD" | "CITY";
  start: number;
  end: number;
};

function entities(letter: Letter): Entity[] {
  const found: Entity[] = [];
  const add = (value: string, type: Entity["type"]) => {
    const start = letter.text.indexOf(value);
    if (start < 0) throw new Error(`"${value}" is not in the letter text`);
    found.push({ text: value, type, start, end: start + value.length });
  };
  for (const child of letter.children) add(child, "CHILD");
  add(letter.city, "CITY");
  return found.sort((a, b) => a.start - b.start);
}

if (!KEY) {
  console.error("INTAKE_SECRET is not set in the root .env");
  process.exit(1);
}

let failed = 0;
for (const [i, letter] of LETTERS.entries()) {
  if (i > 0) await new Promise((r) => setTimeout(r, PAUSE_MS));
  try {
    const res = await fetch(`${API}/intake`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-intake-key": KEY },
      body: JSON.stringify({
        source: "traffic",
        text: letter.text,
        entities: entities(letter),
        attrs: { age_band: letter.age_band, wish: letter.wish },
      }),
    });
    if (!res.ok) {
      failed++;
      console.error(`letter ${i + 1}: intake ${res.status}`);
      continue;
    }
    const body = (await res.json()) as {
      request_id: number;
      subject_token: string;
    };
    console.log(
      `letter ${i + 1}: request ${body.request_id} ${body.subject_token}`,
    );
  } catch (err) {
    failed++;
    console.error(`letter ${i + 1}: ${(err as Error).name}`);
  }
}
process.exit(failed ? 1 : 0);
