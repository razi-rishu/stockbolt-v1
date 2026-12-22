/** Sales & purchases by location: regroups Sales by customer by address, so the totals always match it. */
import { describe, expect, it } from 'vitest';
import { WALK_IN, countryName, groupByLocation, type ContactPlace, type LocationInput } from '@/lib/location-report';

const place = (id: string, country: string | null, region?: string, area?: string, city?: string): ContactPlace => ({
  id, name: id.toUpperCase(), country_code: country, address_city: city ?? null,
  region_id: region ? `r-${region}` : null, region_name: region ?? null, area_id: area ? `a-${area}` : null, area_name: area ?? null,
});
const places = new Map([
  place('a', 'AE', 'Dubai', 'Deira', 'Dubai'), place('b', 'AE', 'Dubai', 'Al Quoz', ' dubai '),
  place('c', 'AE', 'Sharjah'), place('d', 'SA', 'Riyadh'), place('e', null),
].map((p) => [p.id, p]));
const sales: LocationInput[] = [
  { contact_id: 'a', contact_name: 'A', docs: 3, net: 500, profit: 100 },
  { contact_id: 'b', contact_name: 'B', docs: 1, net: 200, profit: 50 },
  { contact_id: 'c', contact_name: 'C', docs: 2, net: 100, profit: 10 },
  { contact_id: 'd', contact_name: 'D', docs: 1, net: 1000, profit: 300 },
  { contact_id: 'e', contact_name: 'E', docs: 1, net: 50, profit: 5 },
  { contact_id: '', contact_name: '', docs: 4, net: 150, profit: 20 },
];
const sum = (rows: { net: number }[]) => rows.reduce((s, r) => s + r.net, 0);

describe('location report', () => {
  it('groups by country, biggest first, no address and walk-in last', () => {
    const rows = groupByLocation(sales, places, 'country');
    expect(rows.map((r) => [r.key, r.net, r.contacts])).toEqual([['SA', 1000, 1], ['AE', 800, 3], [WALK_IN, 150, 1], ['', 50, 1]]);
    expect(sum(rows)).toBe(sum(sales));
    expect(rows[0]!.share).toBe(50);
  });
  it('opens a country onto its regions, and a region onto its areas', () => {
    expect(groupByLocation(sales, places, 'region', [{ level: 'country', key: 'AE' }]).map((r) => [r.label, r.net])).toEqual([['Dubai', 700], ['Sharjah', 100]]);
    const areas = groupByLocation(sales, places, 'area', [{ level: 'country', key: 'AE' }, { level: 'region', key: 'r-Dubai' }]);
    expect(areas.map((r) => [r.label, r.net, r.profit])).toEqual([['Deira', 500, 100], ['Al Quoz', 200, 50]]);
  });
  it('treats " dubai " and "Dubai" as one city', () => {
    expect(groupByLocation(sales, places, 'city').find((r) => r.key === 'dubai')).toMatchObject({ label: 'Dubai', net: 700, contacts: 2 });
  });
  it('lists the customers without an address', () => {
    expect(groupByLocation(sales, places, 'contact', [{ level: 'country', key: '' }]).map((r) => r.label)).toEqual(['E']);
  });
  it('names countries in the reader language', () => {
    expect(countryName('AE', 'en')).toBe('United Arab Emirates');
    expect(countryName('QA', 'ar')).not.toBe('QA');
  });
});
