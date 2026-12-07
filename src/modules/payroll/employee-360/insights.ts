/**
 * Employee page (2026-12) — pure helpers for the Overview: which useful
 * details are still missing, how complete the profile is, and what is coming
 * up (document expiry, probation, contract end, service anniversary).
 * Reads the draft only; nothing here is stored.
 */
import { daysUntil, type Draft } from './draft';

export type MissingKey =
  | 'nationality' | 'date_of_birth' | 'gender' | 'phone' | 'emergency_contact'
  | 'department' | 'branch' | 'employment_type' | 'id_document' | 'passport' | 'visa';

export interface InsightOpts { gcc: boolean; hasBranches: boolean }

/** Fields worth having on every employee, in the order we ask for them. */
function checks(d: Draft, o: InsightOpts): { key: MissingKey; filled: boolean }[] {
  const has = (v: string) => v.trim() !== '';
  return [
    { key: 'phone', filled: has(d.phone) },
    { key: 'nationality', filled: has(d.nationality) },
    { key: 'date_of_birth', filled: has(d.date_of_birth) },
    { key: 'gender', filled: has(d.gender) },
    { key: 'emergency_contact', filled: has(d.emergency_contact_name) || has(d.emergency_contact_phone) },
    { key: 'department', filled: has(d.department) },
    ...(o.hasBranches ? [{ key: 'branch' as const, filled: has(d.branch_id) }] : []),
    { key: 'employment_type', filled: has(d.employment_type) },
    { key: 'id_document', filled: has(d.emirates_id) },
    { key: 'passport', filled: has(d.passport_no) },
    ...(o.gcc ? [{ key: 'visa' as const, filled: has(d.visa_no) }] : []),
  ];
}

export function missingDetails(d: Draft, o: InsightOpts): MissingKey[] {
  return checks(d, o).filter((c) => !c.filled).map((c) => c.key);
}

/**
 * Share of the useful details filled in, as a whole percent.
 * @example completion(draft, { gcc: true, hasBranches: false }) // { filled: 4, total: 10, pct: 40 }
 */
export function completion(d: Draft, o: InsightOpts): { filled: number; total: number; pct: number } {
  const all = checks(d, o);
  const filled = all.filter((c) => c.filled).length;
  return { filled, total: all.length, pct: all.length ? Math.round((filled / all.length) * 100) : 100 };
}

export type UpcomingKind =
  | 'doc_expired' | 'doc_soon' | 'doc_later' | 'probation' | 'contract_ended' | 'contract_end' | 'anniversary';
export type DocKey = 'emirates_id' | 'passport' | 'visa' | 'labour_card';
export interface Upcoming { kind: UpcomingKind; date: string; days: number; doc?: DocKey; years?: number }

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Next anniversary of a joining date on or after today (29 Feb falls on 28 Feb). */
export function nextAnniversary(joining: string, today = new Date()): { date: string; years: number } | null {
  const [y, m, dd] = joining.split('-').map(Number);
  if (!y || !m || !dd) return null;
  const at = (year: number) => {
    const last = new Date(year, m, 0).getDate();
    return new Date(year, m - 1, Math.min(dd, last));
  };
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let year = Math.max(t0.getFullYear(), y + 1);
  if (at(year) < t0) year += 1;
  return { date: iso(at(year)), years: year - y };
}

/**
 * What is coming up for this person, soonest first. Expired documents and an
 * ended contract are alerts (negative days); the rest look ahead `horizon` days.
 */
export function upcoming(d: Draft, o: { gcc: boolean }, today = new Date(), horizon = 180): Upcoming[] {
  const out: Upcoming[] = [];
  const docs: [DocKey, string][] = [
    ['emirates_id', d.emirates_id_expiry], ['passport', d.passport_expiry],
    ...(o.gcc ? [['visa', d.visa_expiry], ['labour_card', d.labour_card_expiry]] as [DocKey, string][] : []),
  ];
  for (const [doc, date] of docs) {
    const n = daysUntil(date, today);
    if (n === null) continue;
    if (n < 0) out.push({ kind: 'doc_expired', date, days: n, doc });
    else if (n <= 60) out.push({ kind: 'doc_soon', date, days: n, doc });
    else if (n <= horizon) out.push({ kind: 'doc_later', date, days: n, doc });
  }
  if (d.is_active) {
    const p = daysUntil(d.probation_end, today);
    if (p !== null && p >= 0 && p <= horizon) out.push({ kind: 'probation', date: d.probation_end, days: p });
    const c = daysUntil(d.contract_end, today);
    if (c !== null && c < 0) out.push({ kind: 'contract_ended', date: d.contract_end, days: c });
    else if (c !== null && c <= horizon) out.push({ kind: 'contract_end', date: d.contract_end, days: c });
    const a = d.joining_date ? nextAnniversary(d.joining_date, today) : null;
    const an = a ? daysUntil(a.date, today) : null;
    if (a && an !== null && an <= 366) out.push({ kind: 'anniversary', date: a.date, days: an, years: a.years });
  }
  return out.sort((x, y) => x.days - y.days);
}

/** Alerts need action now; the rest are just coming up. */
export const isAlert = (u: Upcoming) => u.kind === 'doc_expired' || u.kind === 'contract_ended' || u.kind === 'doc_soon';
