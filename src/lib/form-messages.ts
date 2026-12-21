/**
 * What a form says under a box, for every zod schema in the app (2026-12-21).
 * zod's own words ("Too small: expected string to have >=1 characters") mean
 * nothing to a shop owner. A schema that gives its own message keeps it.
 */
import i18next from 'i18next';
import { z } from 'zod';

type Issue = { code?: string; origin?: string; minimum?: unknown; maximum?: unknown; format?: string; expected?: string; input?: unknown };

export function formMessage(issue: Issue): string {
  const say = (k: string, n?: unknown) => i18next.t(`plainErr.${k}`, { n: String(n ?? '') });
  const empty = issue.input === undefined || issue.input === null || issue.input === '' || Number.isNaN(issue.input);
  if (issue.code === 'too_small') {
    if (issue.origin !== 'string') return say('min_number', issue.minimum);
    return empty ? say('required') : say('min_chars', issue.minimum);
  }
  if (issue.code === 'too_big') return say(issue.origin === 'string' ? 'max_chars' : 'max_number', issue.maximum);
  if (issue.code === 'invalid_format' && issue.format === 'email') return say(empty ? 'required' : 'email');
  if (issue.code === 'invalid_value') return say('choose');
  if (issue.code === 'invalid_type') return say(issue.expected === 'number' ? 'number' : empty ? 'required' : 'check');
  return say('check');
}

export function installFormMessages(): void {
  z.config({ customError: (issue) => formMessage(issue as Issue) });
}
