import { describe, expect, it } from 'vitest';
import { emptyDraft } from '@/modules/payroll/employee-360/draft';
import { completion, missingDetails, nextAnniversary, upcoming } from '@/modules/payroll/employee-360/insights';

const today = new Date(2026, 11, 8); // 2026-12-08

describe('employee insights', () => {
  it('lists missing details, GCC adds visa, branches only when the company has them', () => {
    const d = { ...emptyDraft('EMP-1'), name: 'Anwar', phone: '9947', employment_type: '' };
    expect(missingDetails(d, { gcc: true, hasBranches: false })).toEqual(
      ['nationality', 'date_of_birth', 'gender', 'emergency_contact', 'department', 'employment_type', 'id_document', 'passport', 'visa']);
    expect(missingDetails(d, { gcc: false, hasBranches: true })).toContain('branch');
    expect(missingDetails(d, { gcc: false, hasBranches: true })).not.toContain('visa');
  });

  it('completion counts the filled share', () => {
    const d = { ...emptyDraft(), phone: '1', nationality: 'IN' };
    // phone, nationality, employment_type (full_time default) of 10
    expect(completion(d, { gcc: true, hasBranches: false })).toEqual({ filled: 3, total: 10, pct: 30 });
  });

  it('next anniversary rolls to the next year and handles 29 Feb', () => {
    expect(nextAnniversary('2026-06-01', today)).toEqual({ date: '2027-06-01', years: 1 });
    expect(nextAnniversary('2020-12-20', today)).toEqual({ date: '2026-12-20', years: 6 });
    expect(nextAnniversary('2020-02-29', new Date(2027, 0, 1))).toEqual({ date: '2027-02-28', years: 7 });
  });

  it('upcoming: expired first, then soon, probation, anniversary; inactive skips job dates', () => {
    const d = { ...emptyDraft(), joining_date: '2026-06-01', passport_expiry: '2026-12-01', visa_expiry: '2027-01-10', probation_end: '2027-03-01' };
    const u = upcoming(d, { gcc: true }, today);
    expect(u.map((x) => x.kind)).toEqual(['doc_expired', 'doc_soon', 'probation', 'anniversary']);
    expect(u[0]).toMatchObject({ doc: 'passport', days: -7 });
    expect(upcoming({ ...d, is_active: false }, { gcc: true }, today).map((x) => x.kind)).toEqual(['doc_expired', 'doc_soon']);
  });

  it('India companies ignore visa and labour card dates', () => {
    const d = { ...emptyDraft(), visa_expiry: '2026-12-20', is_active: false };
    expect(upcoming(d, { gcc: false }, today)).toEqual([]);
  });
});
