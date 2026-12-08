/**
 * Service length label. The gratuity amount itself is no longer worked out
 * here: phase179 moved it to the database (gratuity_entitlement /
 * gratuity_estimates), so the employee list, the employee page and the final
 * settlement all show the one figure the company rule gives.
 */
export function serviceLabel(joiningDate: string | null | undefined): string {
  if (!joiningDate) return '—';
  const start = new Date(joiningDate + (joiningDate.length === 10 ? 'T00:00:00' : ''));
  if (isNaN(start.getTime())) return '—';
  const months = Math.max(0, Math.round((Date.now() - start.getTime()) / (30.44 * 24 * 3600 * 1000)));
  const y = Math.floor(months / 12), m = months % 12;
  if (y === 0) return `${m} mo`;
  if (m === 0) return `${y} yr`;
  return `${y} yr ${m} mo`;
}
