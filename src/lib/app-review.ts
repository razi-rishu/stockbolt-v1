/**
 * Asking for a review (2026-12-18). The Android app asks for a Google Play
 * review; the website shows a small card that links to StockBolt's Google
 * Business review page.
 *
 * The app asks at a good moment: after the user has finished real work
 * (REVIEW_AFTER_WINS successful saves) and has used StockBolt for at least
 * REVIEW_AFTER_DAYS days. It then asks at most once every REVIEW_GAP_DAYS.
 * Google decides whether its rating card really shows, and never says, so
 * this rule only decides when we may ask.
 *
 * Kept on this device only (localStorage): nothing here is business data.
 */
import { AppReview } from '@capawesome/capacitor-app-review';
import { create } from 'zustand';
import { isNative } from '@/lib/platform';

/** StockBolt's Google Business review page (website card + profile menu). */
export const GOOGLE_REVIEW_URL = 'https://g.page/r/CVnqgtP84sIAEBM/review';

/** Website only: whether the review card is showing (UI state). */
export const useReviewCard = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));

export const REVIEW_AFTER_WINS = 10;
export const REVIEW_AFTER_DAYS = 7;
export const REVIEW_GAP_DAYS = 60;
const KEY = 'stockbolt.review';
const DAY = 24 * 60 * 60 * 1000;

export interface ReviewState { first_seen: number; wins: number; last_asked: number | null }

/** True when the app may ask now. Pure, so it can be tested. */
export function shouldAskForReview(s: ReviewState, now: number): boolean {
  if (s.wins < REVIEW_AFTER_WINS) return false;
  if (now - s.first_seen < REVIEW_AFTER_DAYS * DAY) return false;
  return s.last_asked === null || now - s.last_asked >= REVIEW_GAP_DAYS * DAY;
}

function read(now: number): ReviewState {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as ReviewState | null;
    if (v && typeof v.first_seen === 'number' && typeof v.wins === 'number') return v;
  } catch { /* a broken value just starts again */ }
  return { first_seen: now, wins: 0, last_asked: null };
}

function write(s: ReviewState): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked: skip asking */ }
}

/**
 * Call after something worked (a save, a confirm). Counts it, and when the
 * rule allows, asks Google Play for its rating card a moment later, so it
 * never covers the "Saved" message or the screen the user is on.
 */
export function noteGoodMoment(now = Date.now()): void {
  const s = read(now);
  s.wins += 1;
  if (!shouldAskForReview(s, now)) { write(s); return; }
  s.last_asked = now;
  write(s);
  setTimeout(() => {
    if (isNative()) {
      AppReview.requestReview().catch((e: unknown) => console.warn('[app-review] request failed', e));
    } else {
      useReviewCard.getState().set(true);
    }
  }, 2500);
}

/** Website: the user left a review (or opened the page) — never ask again. */
export function markReviewed(now = Date.now()): void {
  const s = read(now);
  s.last_asked = Number.MAX_SAFE_INTEGER;
  write(s);
}

/** Opens the Google review page in a new tab. */
export function openGoogleReview(): void {
  window.open(GOOGLE_REVIEW_URL, '_blank', 'noopener,noreferrer');
  markReviewed();
}

/** The "Rate StockBolt" row: opens StockBolt's page in the Play Store. */
export async function openStoreReview(): Promise<void> {
  await AppReview.openAppStore();
}
