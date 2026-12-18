import { describe, expect, it, vi } from 'vitest';

vi.mock('@capawesome/capacitor-app-review', () => ({ AppReview: { requestReview: vi.fn(), openAppStore: vi.fn() } }));
import { REVIEW_AFTER_WINS, shouldAskForReview } from '@/lib/app-review';

const DAY = 24 * 60 * 60 * 1000;
const t0 = Date.UTC(2026, 11, 1);

describe('when the app may ask for a Play review', () => {
  it('waits for enough finished work and a week of use', () => {
    expect(shouldAskForReview({ first_seen: t0, wins: REVIEW_AFTER_WINS - 1, last_asked: null }, t0 + 30 * DAY)).toBe(false);
    expect(shouldAskForReview({ first_seen: t0, wins: REVIEW_AFTER_WINS, last_asked: null }, t0 + 6 * DAY)).toBe(false);
    expect(shouldAskForReview({ first_seen: t0, wins: REVIEW_AFTER_WINS, last_asked: null }, t0 + 7 * DAY)).toBe(true);
  });

  it('asks again only after 60 days', () => {
    const s = { first_seen: t0, wins: 50, last_asked: t0 + 10 * DAY };
    expect(shouldAskForReview(s, t0 + 69 * DAY)).toBe(false);
    expect(shouldAskForReview(s, t0 + 70 * DAY)).toBe(true);
  });
});

describe('after the website user writes a review', () => {
  it('never asks again', () => {
    expect(shouldAskForReview({ first_seen: t0, wins: 500, last_asked: Number.MAX_SAFE_INTEGER }, t0 + 5000 * DAY)).toBe(false);
  });
});
