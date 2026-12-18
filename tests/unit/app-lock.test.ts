import { describe, it, expect } from 'vitest';
import { LOCK_AFTER_MS, shouldRelock } from '@/lib/app-lock';

describe('phone lock timing', () => {
  it('asks again only after more than 5 minutes away', () => {
    expect(LOCK_AFTER_MS).toBe(5 * 60 * 1000);
    expect(shouldRelock(null, 10_000_000)).toBe(false);
    expect(shouldRelock(0, 60_000)).toBe(false);
    expect(shouldRelock(0, LOCK_AFTER_MS)).toBe(false);
    expect(shouldRelock(0, LOCK_AFTER_MS + 1)).toBe(true);
  });
});
