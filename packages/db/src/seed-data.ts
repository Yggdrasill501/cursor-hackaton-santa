import {
  formatToken,
  normalizeValue,
  type Item,
  type ItemId,
  type OrgId,
  type Organisation,
  type Token,
  type TokenType,
} from "@repo/contract";

// Reference data for `pnpm db:seed` and `pnpm demo:reset`. Seeded children are fictional.

export const ORGANISATIONS: Organisation[] = [
  { id: "santa-hq", name: "Santa HQ", kind: "hq", external: false },
  {
    id: "workshop-prague",
    name: "Workshop Prague",
    kind: "workshop",
    external: false,
  },
  {
    id: "workshop-rovaniemi",
    name: "Workshop Rovaniemi",
    kind: "workshop",
    external: false,
  },
  {
    id: "card-contractor",
    name: "Card contractor",
    kind: "contractor",
    external: true,
  },
  {
    id: "reindeer-co",
    name: "Reindeer Co.",
    kind: "logistics",
    external: true,
  },
  {
    id: "mrs-claus-finance",
    name: "Mrs Claus Finance",
    kind: "finance",
    external: false,
  },
];

export const ITEMS: Item[] = [
  {
    id: "robot-army",
    name: "Robotic toy army",
    attrs: { ages: "6-12" },
    unit_cost_eur: 150,
  },
  {
    id: "red-bike",
    name: "Red bike",
    attrs: { colour: "red", ages: "6-8" },
    unit_cost_eur: 120,
  },
  {
    id: "lego-set",
    name: "Lego set",
    attrs: { ages: "6-12" },
    unit_cost_eur: 45,
  },
  {
    id: "plush-reindeer",
    name: "Plush reindeer",
    attrs: { ages: "0-6" },
    unit_cost_eur: 20,
  },
  {
    id: "wooden-sled",
    name: "Wooden sled",
    attrs: { ages: "4-10" },
    unit_cost_eur: 60,
  },
  {
    id: "paint-set",
    name: "Paint set",
    attrs: { ages: "5-12" },
    unit_cost_eur: 15,
  },
  {
    id: "picture-book",
    name: "Picture book",
    attrs: { ages: "3-8" },
    unit_cost_eur: 12,
  },
];

/** Only workshops hold stock. Prague has no robot armies, so the live letter fires the alert. */
export const STOCK: { org_id: OrgId; item_id: ItemId; qty: number }[] = [
  { org_id: "workshop-prague", item_id: "robot-army", qty: 0 },
  { org_id: "workshop-rovaniemi", item_id: "robot-army", qty: 3 },
  { org_id: "workshop-prague", item_id: "red-bike", qty: 2 },
  { org_id: "workshop-rovaniemi", item_id: "red-bike", qty: 3 },
  { org_id: "workshop-prague", item_id: "lego-set", qty: 4 },
  { org_id: "workshop-rovaniemi", item_id: "lego-set", qty: 2 },
  { org_id: "workshop-prague", item_id: "plush-reindeer", qty: 20 },
  { org_id: "workshop-rovaniemi", item_id: "plush-reindeer", qty: 12 },
  { org_id: "workshop-prague", item_id: "wooden-sled", qty: 2 },
  { org_id: "workshop-rovaniemi", item_id: "wooden-sled", qty: 5 },
  { org_id: "workshop-prague", item_id: "paint-set", qty: 6 },
  { org_id: "workshop-rovaniemi", item_id: "paint-set", qty: 3 },
  { org_id: "workshop-prague", item_id: "picture-book", qty: 15 },
  { org_id: "workshop-rovaniemi", item_id: "picture-book", qty: 5 },
];

export interface VaultSeedRow {
  token: Token;
  type: TokenType;
  n: number;
  real_value: string;
  normalized_value: string;
}

function vaultRows(type: TokenType, values: string[]): VaultSeedRow[] {
  return values.map((real_value, i) => ({
    token: formatToken(type, i + 1),
    type,
    n: i + 1,
    real_value,
    normalized_value: normalizeValue(real_value),
  }));
}

export const SEEDED_CHILDREN = [
  "Eliška",
  "Matěj",
  "Aino",
  "Jakub",
  "Sofie",
  "Vojtěch",
];
/** New York is seeded last so the live letter's "NY" is always [[CITY_5]]. */
export const SEEDED_CITIES = [
  "Ostrava",
  "Brno",
  "Plzeň",
  "Olomouc",
  "New York",
];

/**
 * Pins the token numbers: the live letter always gets Peter Theil = [[CHILD_7]] (his sign-off
 * "Peter" too), New York = [[CITY_5]] and "west st." = [[ADDRESS_1]] (no addresses are seeded).
 */
export const VAULT_SEED: VaultSeedRow[] = [
  ...vaultRows("CHILD", SEEDED_CHILDREN),
  ...vaultRows("CITY", SEEDED_CITIES),
];

export const CITY_ZONES: Record<string, string> = {
  Brno: "CZ-South",
  Ostrava: "CZ-North-East",
  Plzeň: "CZ-West",
  Olomouc: "CZ-East",
  "New York": "US-East",
};
export const FALLBACK_ZONE = "CZ";

/** Inflected form -> base form, applied before normalizeValue. */
export const CITY_ALIASES: Record<string, string> = {
  Brně: "Brno",
  Brna: "Brno",
  Brnem: "Brno",
  Ostravě: "Ostrava",
  Ostravy: "Ostrava",
  Plzni: "Plzeň",
  Plzně: "Plzeň",
  Olomouci: "Olomouc",
  Olomouce: "Olomouc",
  NY: "New York",
  "N.Y.": "New York",
  NYC: "New York",
};

const ZONES_BY_KEY = new Map(
  Object.entries(CITY_ZONES).map(([city, zone]) => [
    normalizeValue(city),
    zone,
  ]),
);
const ALIASES_BY_KEY = new Map(
  Object.entries(CITY_ALIASES).map(([alias, city]) => [
    normalizeValue(alias),
    city,
  ]),
);

/** "v Brně" style forms -> base city name; unknown values come back unchanged. */
export function resolveCityAlias(value: string): string {
  return ALIASES_BY_KEY.get(normalizeValue(value)) ?? value;
}

/** Delivery zone for a city (aliases resolved), or FALLBACK_ZONE. */
export function zoneForCity(value: string): string {
  return (
    ZONES_BY_KEY.get(normalizeValue(resolveCityAlias(value))) ?? FALLBACK_ZONE
  );
}
