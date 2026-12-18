/**
 * Phone lock choice (UI state only), saved on this phone per signed-in user.
 * See src/lib/app-lock.ts.
 */
import { create } from 'zustand';

const KEY = 'stockbolt.appLock';

interface Saved { on: Record<string, true>; offered: Record<string, true> }

function read(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
    return { on: v.on ?? {}, offered: v.offered ?? {} };
  } catch {
    return { on: {}, offered: {} };
  }
}

interface AppLockState extends Saved {
  setOn: (user_id: string, on: boolean) => void;
  markOffered: (user_id: string) => void;
}

export const useAppLockStore = create<AppLockState>((set, get) => {
  const save = (next: Saved) => {
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (e) { console.warn('[app-lock] save failed', e); }
    set(next);
  };
  return {
    ...read(),
    setOn: (user_id, on) => {
      const { [user_id]: _old, ...rest } = get().on;
      void _old;
      save({ on: on ? { ...rest, [user_id]: true } : rest, offered: { ...get().offered, [user_id]: true } });
    },
    markOffered: (user_id) => save({ on: get().on, offered: { ...get().offered, [user_id]: true } }),
  };
});
