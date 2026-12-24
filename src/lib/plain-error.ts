/**
 * Turns what the database says into what the user reads (2026-12-21).
 *
 * The database answers in its own words: 'confirm_invoice: date 2026-01-05 on
 * or before period lock 2026-01-31', 'null value in column "customer_id"…'.
 * A shop owner can't act on that. Every message here says what is wrong in
 * the app's own words, and where in the menu to put it right.
 *
 * SupabaseDataError runs every database error through plainError(), so all
 * screens get this at once. The original stays on `error.raw` for the console
 * and for the few screens that look for a code: read it with rawMessage().
 *
 * Adding a message: add a RULES row (first match wins) and its text to
 * plainErr in en.json and ar.json.
 */
import i18next from 'i18next';

/** 'network' and 'unknown' have no exact reason; 'reason' says exactly what is wrong. */
export type PlainKind = 'network' | 'permission' | 'not_found' | 'reason' | 'unknown';
export interface PlainError { text: string; kind: PlainKind }

type Params = Record<string, string>;
interface Ctx { body: string; raw: string; m: RegExpExecArray; numbers: string[]; dates: string[] }
type Rule = [RegExp, string, ((c: Ctx) => Params | string)?, PlainKind?];

const UUID = /["']?\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b["']?/gi;
const say = (key: string, params?: Params) => i18next.t(`plainErr.${key}`, params ?? {});
const has = (key: string) => i18next.exists(`plainErr.${key}`);

/** Function and context names in front of a message: 'invoices.confirm: confirm_invoice: '. */
const PREFIX = /^(?:[a-z][\w$]*(?:[._:][\w$]+)+(?:\([\w ]*\))?:\s+|_[a-z_]+:\s+|(?:approvals?|settle|team|support|repack|payroll|sales|products?|forbidden):\s+)+/i;
export const stripContext = (raw: string) => raw.replace(PREFIX, '').trim();

// Which document a message is about. The first that fits wins, so the exact ones come first.
const DOCS: [RegExp, string][] = [
  [/credit.?note/i, 'credit_note'], [/debit.?note/i, 'debit_note'], [/sales.?return|purchase.?return|\breturn\b/i, 'return'],
  [/refund/i, 'refund'], [/pdc|cheque/i, 'cheque'], [/opening/i, 'opening_balance'], [/goods.?receipt|\bgrn/i, 'goods_receipt'],
  [/purchase.?order/i, 'purchase_order'], [/sales.?order|\border/i, 'sales_order'], [/delivery/i, 'delivery_note'], [/quote/i, 'quote'],
  [/vendor.?bill|\bbill/i, 'bill'], [/invoice/i, 'invoice'], [/vendor.?payment|customer.?receipt|receipt|payment/i, 'payment'],
  [/bank.?account|bank_accounts/i, 'bank_account'], [/bank.?transfer|stock.?transfer|transfer/i, 'transfer'], [/expense/i, 'expense'],
  [/adjustment/i, 'adjustment'], [/repack/i, 'repack'], [/journal|\bJE\b/i, 'journal'], [/pos_session|session/i, 'pos_session'],
  [/warehouse/i, 'warehouse'], [/contact|customer|supplier/i, 'contact'], [/product/i, 'product'], [/brand/i, 'brand'], [/categor/i, 'category'],
  [/employee|staff/i, 'employee'], [/leave.salary/i, 'leave_salary'], [/payroll|\bruns?\b/i, 'payroll'], [/leave/i, 'leave'], [/asset/i, 'asset'], [/unit/i, 'unit'], [/account/i, 'account'],
];
/** From the message itself; from the function's name only when the message names none. */
export function docOf(body: string, raw: string): string {
  const hit = DOCS.find(([re]) => re.test(body.replace(/_/g, ' '))) ?? DOCS.find(([re]) => re.test(raw.replace(/_/g, ' ')));
  return say(`doc.${hit?.[1] ?? 'record'}`);
}

/** 'bank_account_id' → 'Bank or cash account'. Null when the app has no name for it. */
export function fieldLabel(name: string): string | null {
  const bare = name.replace(/^p_(?:header\.|coa\.)?/, '');
  for (const k of [bare, bare.replace(/_id$/, ''), `${bare}_id`]) if (has(`field.${k}`)) return say(`field.${k}`);
  return null;
}
const missing = (name: string) => {
  const label = fieldLabel(name);
  return label ? say('empty', { field: label }) : say('empty_some');
};

const doc = (c: Ctx): Params => ({ doc: docOf(c.body, c.raw) });

/** 'You entered 500, but only 300 is available' — or without figures when the message has none. */
function amounts(c: Ctx, key: string): string {
  const [a, b] = c.numbers;
  return a && b ? say(key, { a, b }) : say('amount_high');
}

function lock(c: Ctx): string {
  const until = /lock(?:ed)?[^\d]{0,24}(\d{4}-\d{2}-\d{2})/i.exec(c.body)?.[1];
  const date = c.dates.find((d) => d !== until);
  if (until) return date ? say('locked_until', { date, until }) : say('locked_only', { until });
  return date ? say('locked_date', { date }) : say('locked');
}

function status(c: Ctx): string {
  const word = /(?:status(?: is)?\s*[=:]?\s*|already |this one is |is )"?(draft|confirmed|void|voided|paid|posted|cancelled|cleared|bounced|deposited|completed|received|billed|closed|open|reversed|pending)\b/i.exec(c.body)?.[1]?.toLowerCase();
  const now = word ? say('status_now', { ...doc(c), status: say(`status.${word === 'voided' ? 'void' : word}`) }) : say('status_changed', doc(c));
  const need = /(not (?:in )?draft|only (?:a )?draft|is not a draft|only draft)/i.test(c.body) ? 'need_draft'
    : /(not confirmed|must be confirmed|only (?:a )?confirmed)/i.test(c.body) && word === 'draft' ? 'need_confirmed' : 'need_refresh';
  return `${now} ${say(need, doc(c))}`;
}

function permission(c: Ctx): string {
  const area = /\b(sales|purchasing|inventory|accounting|banking|payroll|settings|reports|products|contacts|users|pos|expenses|projects)\.(read|write|manage)/i.exec(c.raw)?.[1]?.toLowerCase();
  return area ? say('permission_area', { area: say(`area.${area}`) }) : say('permission');
}

function duplicate(c: Ctx): string {
  const name = c.m[1]!.toLowerCase();
  const known = Object.keys(DUPLICATE).find((k) => name.includes(k));
  return say(known ? `dup.${DUPLICATE[known]}` : 'dup.other');
}
const DUPLICATE: Record<string, string> = {
  products_company_id_sku: 'sku', brands_company_id_name: 'brand', brands_company_sku_code: 'brand_code', warehouses_company_id_code: 'warehouse',
  chart_of_accounts_company_id_code: 'account', product_units_barcode: 'barcode', product_units_name: 'pack', employees_company_id_code: 'employee',
  employees_user_id: 'login', exchange_rates_unique: 'rate', holidays_unique: 'holiday', leave_types_company_id_code: 'code', units_of_measure_company_id_code: 'code',
  salary_components: 'code', social_schemes: 'code', company_invites: 'invite', payroll_runs_live_period: 'payroll_month', bank_reconciliations_one_open: 'recon_open',
  bank_reconciliations_company: 'recon_date', _number_key: 'number', one_canonical_per_source: 'posted', approval_requests_one_pending: 'waiting',
  product_serials: 'serial', employee_exits: 'exit',
};

/** A sentence the database wrote for people. They exist in English only, so Arabic introduces them. */
function written(body: string): string {
  const s = body.charAt(0).toUpperCase() + body.slice(1);
  const sentence = /[.!?)]$/.test(s) ? s : `${s}.`;
  return (i18next.language || 'en').startsWith('ar') ? say('reason', { sentence }) : sentence;
}

const RULES: Rule[] = [
  // The connection and the sign-in.
  [/failed to fetch|networkerror|network ?(?:request )?(?:failed|error)|load failed|err_internet|can't reach the server/i, 'network', undefined, 'network'],
  [/statement timeout|canceling statement|timed? ?out|\b50[234]\b|bad gateway|service unavailable/i, 'slow', undefined, 'network'],
  [/deadlock|could not serialize/i, 'busy'],
  [/jwt|not (?:signed in|authenticated)|sign in required|auth session missing|refresh token/i, 'signed_out', undefined, 'permission'],
  [/no company for (?:this )?user|no company\b|not signed in to a company/i, 'no_company', undefined, 'permission'],

  // Signing in and registering.
  [/invalid login credentials|invalid_credentials/i, 'wrong_login'],
  [/email not confirmed/i, 'confirm_email'],
  [/already (?:been )?registered/i, 'registered'],
  [/password .*(?:at least|weak|easy to guess|should contain)|weak_password|pwned/i, 'weak_password'],
  [/different from the old password|same_password/i, 'same_password'],
  [/(?:link|token|otp) .*(?:expired|invalid)|otp_expired/i, 'old_link'],
  [/rate.?limit|too many requests|only request this after|\b429\b/i, 'too_many_tries'],

  // Accounts and bank set-up.
  [/\b(?:COA|accounts?)\b[^\d]{0,14}\b(\d{4})\b[^.]*?(?:not found|missing|inactive)|\b(\d{4})\b[^.]*?\baccount\b[^.]*?not found|\b(3010)\b[^.]*not seeded/i, 'account_missing', (c) => ({ code: (c.m[1] ?? c.m[2] ?? c.m[3])! })],
  [/account code (\S+) not found or inactive/i, 'account_missing', (c) => ({ code: c.m[1]! })],
  [/has no (?:GL account|coa link|code)|no GL account mapped/i, 'bank_unlinked'],
  [/no expense account found for service line/i, 'service_account'],
  [/(?:bank or cash account is required|bank account is required|no deposit_account)/i, 'pick_bank'],
  [/platform admin only|operators only/i, 'staff_only', undefined, 'permission'],

  // Locked period, balance, reconciled.
  [/period lock|locked period|period is locked|in a locked|books are locked/i, 'locked', lock],
  [/bank-reconciled|is reconciled/i, 'reconciled', doc],
  [/reconciliation .* is locked/i, 'recon_locked'],
  [/does(?:n't| not) balance|unbalanced|debits minus credits/i, 'unbalanced'],

  // Amounts.
  [/existing allocations total/i, 'alloc_over_edit', (c) => amounts(c, 'alloc_over_edit')],
  [/allocations? total/i, 'alloc_over', (c) => amounts(c, 'alloc_over')],
  [/^amount .* (?:exceeds available balance)/i, 'over_available', (c) => amounts(c, 'over_available')],
  [/^amount .* is more than (?:invoice|bill)\b.* still owes/i, 'over_owed', (c) => (c.numbers[0] ? { a: c.numbers[0], ...doc(c) } : say('amount_high'))],
  [/^refund .* exceeds/i, 'over_refund', (c) => amounts(c, 'over_refund')],
  [/same document is listed twice/i, 'listed_twice'],
  [/^nothing to apply/i, 'nothing_to_apply'],
  [/amount must be (?:positive|> 0)/i, 'amount_zero'],
  [/quantity must be > 0/i, 'qty_zero'],
  [/unit_cost must be/i, 'cost_negative'],
  [/numeric field overflow|out of range/i, 'too_big'],

  // The wrong kind of payment, and landed cost.
  [/(?:only|expects an?) (?:inbound|outbound) (?:payment|receipt)s?|expects classification=|is not a .*refund \(type/i, 'wrong_payment'],
  [/landed_cost_total is not allowed/i, 'landed_grn'],
  [/landed_cost_total > 0/i, 'landed_goods'],
  [/proceeds account is required/i, 'proceeds'],

  // Something not filled in.
  [/cheque number is required/i, 'cheque_no'],
  [/cheque due date is required/i, 'cheque_due'],
  [/customer_id required for credit sale/i, 'credit_customer'],
  [/from and to warehouse must differ/i, 'same_warehouse'],
  [/no warehouse and no default|no warehouse found/i, 'no_warehouse'],
  [/null value in column "(\w+)"/i, 'empty', (c) => missing(c.m[1]!)],
  [/\b(?:p_\w+\.)?(p_\w+|\w+_id|name|email|code) (?:is )?required/i, 'empty', (c) => missing(c.m[1]!)],
  [/missing required field|missing values|must be a JSON|invalid_input/i, 'empty_some'],

  [/not saved\. You may not have permission/i, 'permission', permission, 'permission'],
  // Already says what to do ('Only draft invoices can be deleted. Void it instead.').
  [/^[^=_]+[.] [A-Z][^=_]+$/, 'reason', (c) => written(c.body)],
  [/^only (?:an? )?admin(?:istrator)?\b/i, 'admin_only', undefined, 'permission'],

  // Not allowed for this login. 'not allowed' alone also appears in business rules, so only the whole message counts.
  [/row-level security|permission denied|insufficient privilege|do(?:es)? not have permission|don't have permission|requires .*permission|cross-tenant|forbidden|caller not in company|user not in your company|not authorized|\b42501\b|^not allowed\b/i, 'permission', permission, 'permission'],

  // The document moved on.
  [/multiple advance applications/i, 'many_advances', doc],
  [/already has an open POS session/i, 'pos_open'],
  [/is not a supplier/i, 'not_supplier'],
  [/is not a customer/i, 'not_customer'],
  [/allocat.* belongs to a different contact/i, 'other_contact'],
  [/double-post blocked|already posted\b(?!.*reverse)/i, 'posted', doc],
  [/status\s*=|not in draft|is not draft|not confirmed\b|is not a draft|already (?:void|confirmed|closed|paid)\b|^already |must be confirmed|only confirmed|only draft|^only received pdcs|cannot cancel pdc/i, 'status_changed', status],

  // The database's own refusals.
  [/duplicate key value violates unique constraint "([a-z0-9_]+)"/i, 'dup.other', duplicate],
  [/update or delete on table "(\w+)"/i, 'in_use', (c) => ({ doc: docOf(c.m[1]!, '') })],
  [/is still referenced/i, 'in_use', doc],
  [/violates foreign key constraint "(\w+?)_(\w+?)_fkey/i, 'choose_again'],
  [/violates check constraint/i, 'bad_value'],
  [/value too long for type character varying\((\d+)\)/i, 'too_long', (c) => ({ n: c.m[1]! })],
  [/invalid input syntax for type uuid/i, 'empty_some'],
  [/invalid input syntax for type (?:numeric|integer|double|bigint)[^:]*: "([^"]*)"/i, 'bad_number', (c) => ({ v: c.m[1]! })],
  [/(?:invalid input syntax for type (?:date|timestamp)|date\/time field value out of range)[^:]*: "([^"]*)"/i, 'bad_date', (c) => ({ v: c.m[1]! })],
  [/maximum allowed size|payload too large|entity too large/i, 'file_big'],
  [/mime type .* not supported/i, 'file_type'],
  [/could not find the function|could not find the .* column|schema cache|does not exist|PGRST20\d/i, 'app_old', undefined, 'unknown'],
  [/PGRST116|multiple \(or no\) rows|cannot coerce the result/i, 'not_found', doc, 'not_found'],
  // Not found: only when the message is nothing more than that; a longer one says what to do.
  [/^(?:linked |source |a |the )?[\w %".()-]{0,70}\bnot found(?: (?:for|in) (?:this |your )?company)?(?: [\w-]*)?\.?$|^no live .* found/i, 'not_found', doc, 'not_found'],
];

// What is left is either a sentence written for people or something technical.
const TECHNICAL = /\b[a-z]+_[a-z0-9_]+\b|\b(?:JE|COA|CoA|RPC|JSON|SQL|ICV|sha256|null|undefined|uuid|enum|relation|column|constraint|syntax|function|trigger|schema|operator|TypeError)\b|[{}<>=]|::|\bat position\b/;

/** What to show for a raw database message, and how sure it is. */
export function plainError(raw: string): PlainError {
  const body = stripContext(raw ?? '');
  const clean = body.replace(UUID, '').replace(/\s{2,}/g, ' ').trim();
  const ctxBase = {
    body: clean, raw: raw ?? '',
    dates: clean.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [],
    numbers: clean.replace(/\b\d{4}-\d{2}-\d{2}\b/g, '').match(/(?<![\w.,-])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?![\w-])/g) ?? [],
  };
  for (const [re, key, make, kind] of RULES) {
    const m = re.exec(clean);
    if (!m) continue;
    const made = make?.({ ...ctxBase, m });
    return { text: typeof made === 'string' ? made : say(key, made), kind: kind ?? 'reason' };
  }
  if (!clean || TECHNICAL.test(clean)) return { text: say('unknown'), kind: 'unknown' };
  return { text: written(clean), kind: 'reason' };
}

/** The original message, for code that looks for a marker in it. Never show this. */
export function rawMessage(e: unknown): string {
  if (e && typeof e === 'object') {
    const x = e as { raw?: unknown; message?: unknown };
    if (typeof x.raw === 'string') return x.raw;
    if (typeof x.message === 'string') return x.message;
  }
  return String(e ?? '');
}

/** 'Name is empty. Fill it in…' for a field the app checks itself. */
export const emptyField = (name: string): string => missing(name);
export const negativeField = (name: string): string => say('negative', { field: fieldLabel(name) ?? name });

/** What to show for any caught error: its sentence, without the class name String(e) adds. */
export function errorText(e: unknown): string {
  makePlain(e);
  return e instanceof Error && e.message ? e.message : say('unknown');
}

/**
 * A mistake in the app's own code ("Cannot read properties of undefined") or a
 * failed fetch never went through SupabaseDataError. main.tsx runs every failed
 * read and save through this first, so no screen can print it.
 */
export function makePlain(e: unknown): void {
  if (!(e instanceof TypeError || e instanceof RangeError || e instanceof ReferenceError || e instanceof SyntaxError) || 'raw' in e) return;
  const plain = plainError(e.message);
  const network = plain.kind === 'network';
  console.error('[app]', e.stack ?? e.message);
  Object.assign(e, { raw: e.message, kind: network ? 'network' : 'unknown', message: network ? plain.text : say('unknown') });
}
