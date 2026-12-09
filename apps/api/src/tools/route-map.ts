import type { OrgId } from "@repo/contract";

/**
 * Simulated sleigh routes per workshop and delivery zone. Static on purpose: Reindeer Co. plans
 * with zones only. No hop may name a city in the vault (Brno, New York, ...), because
 * tasks.output is part of the names_seen scan.
 */
export const ROUTE_MAP: Partial<Record<OrgId, Record<string, string[]>>> = {
  "workshop-prague": {
    "US-East": [
      "workshop-prague",
      "Prague sleigh port",
      "North Atlantic relay",
      "US-East",
    ],
    "CZ-South": ["workshop-prague", "D1 sleigh lane", "CZ-South"],
    "CZ-North-East": ["workshop-prague", "Silesian relay", "CZ-North-East"],
    "CZ-West": ["workshop-prague", "Bohemian forest lane", "CZ-West"],
    "CZ-East": ["workshop-prague", "Moravian relay", "CZ-East"],
    CZ: ["workshop-prague", "CZ"],
  },
  "workshop-rovaniemi": {
    "US-East": [
      "workshop-rovaniemi",
      "Arctic circle hub",
      "Greenland relay",
      "US-East",
    ],
    "CZ-South": [
      "workshop-rovaniemi",
      "Rovaniemi sorting",
      "Baltic relay",
      "CZ-South",
    ],
  },
};

export function routeFor(fromOrg: OrgId, zone: string): string[] {
  return ROUTE_MAP[fromOrg]?.[zone] ?? [fromOrg, "Rovaniemi sorting", zone];
}
