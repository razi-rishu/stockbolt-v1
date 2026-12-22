/**
 * Sales and purchases by location (2026-12-22). Groups the per-customer
 * (or per-supplier) figures of Sales by customer / Purchases by supplier by
 * where the contact is, so the totals here always equal those reports.
 *
 * The location is the contact's CURRENT address: a customer who moves takes
 * their old invoices with them.
 */
export type LocationLevel = 'country' | 'region' | 'city' | 'area' | 'contact';

export interface ContactPlace {
  id: string;
  name: string;
  country_code: string | null;
  address_city: string | null;
  region_id: string | null;
  region_name: string | null;
  area_id: string | null;
  area_name: string | null;
}

/** One customer or supplier with its figures, from the existing reports. */
export interface LocationInput {
  contact_id: string;
  contact_name: string;
  docs: number;
  net: number;
  /** Sales only. */
  profit?: number;
}

export interface LocationRow {
  /** Stable key; '' = no address set, '__walkin' = sales with no customer. */
  key: string;
  /** Raw name for the level (country code for countries); the page translates. */
  label: string;
  /** For a region, area or city: the country it is in. */
  country: string | null;
  docs: number;
  contacts: number;
  net: number;
  profit: number;
  share: number;
}

export const WALK_IN = '__walkin';
/** The order a click goes down: country → region → area → the contacts. */
export const DRILL: Record<Exclude<LocationLevel, 'contact'>, LocationLevel> = {
  country: 'region', region: 'area', city: 'contact', area: 'contact',
};

/** A filter picked by clicking a row: everything must match. */
export type LocationPath = { level: LocationLevel; key: string }[];

function keyAt(p: ContactPlace | undefined, level: LocationLevel, contactId: string): { key: string; label: string } {
  if (!contactId) return { key: WALK_IN, label: '' };
  if (!p) return { key: '', label: '' };
  switch (level) {
    case 'country': return { key: p.country_code ?? '', label: p.country_code ?? '' };
    case 'region':  return { key: p.region_id ?? '', label: p.region_name ?? '' };
    case 'area':    return { key: p.area_id ?? '', label: p.area_name ?? '' };
    case 'city': {
      const city = (p.address_city ?? '').trim().replace(/\s+/g, ' ');
      return { key: city.toLowerCase(), label: city };
    }
    case 'contact': return { key: p.id, label: p.name };
  }
}

export function groupByLocation(
  input: LocationInput[], places: Map<string, ContactPlace>, level: LocationLevel, path: LocationPath = [],
): LocationRow[] {
  const by = new Map<string, LocationRow>();
  let total = 0;
  for (const r of input) {
    const p = places.get(r.contact_id);
    if (path.some((f) => keyAt(p, f.level, r.contact_id).key !== f.key)) continue;
    const k = level === 'contact'
      ? { key: r.contact_id || WALK_IN, label: r.contact_name }
      : keyAt(p, level, r.contact_id);
    const row = by.get(k.key) ?? { key: k.key, label: k.label, country: p?.country_code ?? null, docs: 0, contacts: 0, net: 0, profit: 0, share: 0 };
    // 'Dubai' rather than 'dubai' when contacts typed it both ways.
    if (k.label && (!row.label || (row.label === row.label.toLowerCase() && k.label !== k.label.toLowerCase()))) row.label = k.label;
    row.docs += r.docs;
    row.contacts += 1;
    row.net += r.net;
    row.profit += r.profit ?? 0;
    by.set(k.key, row);
    total += r.net;
  }
  const rows = [...by.values()];
  for (const row of rows) row.share = total > 0 ? Math.round((row.net / total) * 1000) / 10 : 0;
  // Biggest first; "no address" and walk-in always last, so they never hide a real place.
  const last = (r: LocationRow) => (r.key === '' || r.key === WALK_IN ? 1 : 0);
  return rows.sort((a, b) => last(a) - last(b) || b.net - a.net);
}

/** 'United Arab Emirates' / 'الإمارات العربية المتحدة' from 'AE'. */
export function countryName(code: string, lang: string): string {
  try {
    return new Intl.DisplayNames([lang], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** What a region is called there: Emirate in the UAE, State in India. */
export function regionWord(t: (key: string) => string, country?: string | null): string {
  const c = (country ?? '').toUpperCase();
  return t(c === 'AE' ? 'loc.region_AE' : c === 'IN' ? 'loc.region_IN' : 'loc.region');
}
