/**
 * Turns an error from the database, the network or the app into two plain
 * sentences for the user: what went wrong, and what to do about it
 * (UI states, 2026-12-18). Returns i18n keys; the screen translates them.
 *
 * A message the database raised on purpose (a posting rule, a locked
 * period) is already written for people, so it is shown as it is.
 */
export interface FriendlyError {
  /** i18n key for "what went wrong". */
  what: string;
  /** i18n key for "how to fix it". */
  fix: string;
  /** The database's own sentence, when it wrote one for people. */
  detail?: string;
}

interface Errish { raw?: unknown; kind?: unknown; message?: unknown; code?: unknown; status?: unknown; name?: unknown }

export function friendlyError(err: unknown, online = typeof navigator === 'undefined' || navigator.onLine !== false): FriendlyError {
  const e = (err && typeof err === 'object' ? err : { message: String(err ?? '') }) as Errish;
  const msg = typeof e.message === 'string' ? e.message : '';
  // A database error already carries its plain sentence: only name the kind.
  if (typeof e.raw === 'string' && online) {
    if (e.kind === 'network') return { what: 'uiState.err_network', fix: 'uiState.fix_network' };
    if (e.kind === 'unknown') return { what: 'uiState.err_unknown', fix: 'uiState.fix_unknown' };
    return { what: 'uiState.err_reason', fix: 'uiState.fix_reason', detail: msg };
  }
  const code = typeof e.code === 'string' ? e.code : '';
  const status = typeof e.status === 'number' ? e.status : 0;

  if (!online || /failed to fetch|networkerror|network request failed|load failed|err_internet/i.test(msg)) {
    return { what: 'uiState.err_network', fix: 'uiState.fix_network' };
  }
  if (code === '42501' || status === 401 || status === 403 || /permission denied|not allowed|row-level security|jwt/i.test(msg)) {
    return { what: 'uiState.err_permission', fix: 'uiState.fix_permission' };
  }
  if (code === 'PGRST116' || status === 404) {
    return { what: 'uiState.err_not_found', fix: 'uiState.fix_not_found' };
  }
  if (code === '23505') return { what: 'uiState.err_duplicate', fix: 'uiState.fix_duplicate' };
  if (/period.*lock|locked period|books are locked/i.test(msg)) {
    return { what: 'uiState.err_locked', fix: 'uiState.fix_locked', detail: msg };
  }
  // P0001 = RAISE EXCEPTION in a database function: a sentence meant for people.
  if (code === 'P0001' || code === '23514') return { what: 'uiState.err_rule', fix: 'uiState.fix_rule', detail: msg };
  if (status >= 500 || /timeout|timed out/i.test(msg)) return { what: 'uiState.err_server', fix: 'uiState.fix_server' };
  return { what: 'uiState.err_unknown', fix: 'uiState.fix_unknown', detail: msg || undefined };
}

/** friendlyError() as one line: what went wrong, what to do, and the exact reason when known. */
export function friendlyText(t: (key: string) => string, err: unknown): string {
  const f = friendlyError(err);
  return [t(f.what), t(f.fix), f.detail].filter(Boolean).join(' ');
}
