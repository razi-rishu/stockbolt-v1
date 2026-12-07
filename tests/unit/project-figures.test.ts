/**
 * Project page (2026-12) — timeline and budget helpers. Pure: no database.
 */
import { describe, it, expect } from 'vitest';
import { projectTimeline, budgetUsedPct } from '@/modules/projects/project-figures';

describe('projectTimeline', () => {
  it('half way through a running job', () => {
    expect(projectTimeline('2026-01-01', '2026-01-31', 'active', '2026-01-16'))
      .toEqual({ kind: 'running', days: 15, pct: 50, overdue: false });
  });

  it('overdue only while still planned or active', () => {
    expect(projectTimeline('2026-01-01', '2026-01-31', 'active', '2026-02-05'))
      .toEqual({ kind: 'overdue', days: 5, pct: 100, overdue: true });
    expect(projectTimeline('2026-01-01', '2026-01-31', 'completed', '2026-02-05').overdue).toBe(false);
    expect(projectTimeline('2026-01-01', '2026-01-31', 'cancelled', '2026-02-05').kind).toBe('closed');
  });

  it('not started yet counts days to the start', () => {
    expect(projectTimeline('2026-03-10', '2026-04-10', 'planned', '2026-03-01'))
      .toEqual({ kind: 'not_started', days: 9, pct: 0, overdue: false });
  });

  it('the end date itself is not overdue', () => {
    expect(projectTimeline('2026-01-01', '2026-01-31', 'active', '2026-01-31'))
      .toEqual({ kind: 'running', days: 0, pct: 100, overdue: false });
  });

  it('copes with missing dates', () => {
    expect(projectTimeline(null, null, 'active', '2026-01-01').kind).toBe('no_dates');
    expect(projectTimeline('2026-01-01', null, 'active', '2026-02-01'))
      .toEqual({ kind: 'running', days: null, pct: null, overdue: false });
    expect(projectTimeline(null, '2026-01-31', 'active', '2026-01-10'))
      .toEqual({ kind: 'running', days: 21, pct: null, overdue: false });
  });
});

describe('budgetUsedPct', () => {
  it('rounds cost against the estimate', () => {
    expect(budgetUsedPct(250, 1000)).toBe(25);
    expect(budgetUsedPct(1234, 1000)).toBe(123);
  });
  it('has no percentage without a cost estimate', () => {
    expect(budgetUsedPct(100, 0)).toBeNull();
  });
});
