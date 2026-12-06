// Pre-flight for the size of a circle in the by-area lookups (price spread, rental yield, asking prices).

// Mirrors the API spatial limit: a larger area is refused server-side, so the call is stopped here, free.
export const AREA_LOOKUP_MAX_KM2 = 10;

// Largest radius, rounded down to metres, whose circle still fits the limit.
const MAX_RADIUS_KM = Math.floor(Math.sqrt(AREA_LOOKUP_MAX_KM2 / Math.PI) * 1000) / 1000;

/** Refusal text for a circle over the limit; null = it fits (or no radius was given). */
export function circleTooLargeError(radiusKm: number | undefined): string | null {
  if (radiusKm === undefined || Math.PI * radiusKm * radiusKm <= AREA_LOOKUP_MAX_KM2) return null;
  return `The circle covers more than ${AREA_LOOKUP_MAX_KM2} km² (radiusKm up to ${MAX_RADIUS_KM}). Use a smaller radius.`;
}
