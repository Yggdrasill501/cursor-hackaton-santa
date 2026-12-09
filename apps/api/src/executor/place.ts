/** The real last hop: "<street>, <town>", whichever of them exists, or the zone when neither does. */
export function buildPlace(
  street: string | null,
  town: string | null,
  zone: string,
): string {
  const parts = [street, town].filter(
    (p): p is string => !!p && p.trim() !== "",
  );
  return parts.length > 0 ? parts.join(", ") : zone;
}
