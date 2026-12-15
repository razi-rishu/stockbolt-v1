# Improvement plan — December 2026

Source: the analysis of 2026-12-14 (November audit `docs/erp-real-world-audit/`
re-checked against today's code and local staging). Worked in this order.
Tick = built AND verified on local staging. "Prod" column = SQL Rashid applies.

## Progress

| Step | Section | Done | Left |
|---|---|---|---|
| 1 | Lock the books | 8 / 8 | 0 (prod SQL to apply) |
| 2 | Reports tell the truth | 7 / 7 | 0 (prod SQL to apply) |
| 3 | Safety net | 6 / 6 | 0 (prod SQL to apply) |
| 4 | Code health | 4 / 4 | 0 (no SQL) |
| 5 | Security | 4 / 5 | 1 (the restore drill: Rashid) + prod SQL to apply |
| 6 | Features | 6 / 6 | 0 (prod SQL to apply) |

## Step 1 — Lock the books

| # | Item | Audit | Status | Prod SQL |
|---|---|---|---|---|
| 1.1 | Posted documents can't be changed, deleted or created as confirmed except through Confirm / Reopen / Void | SEC-02 | ✅ staging 43/43 | phase205 (check first: `scripts/check-before-phase205.sql`) |
| 1.2 | A payment can't settle more than an invoice / bill / note owes (discounts counted); not on a void or another company's document | PAY-01 | ✅ staging 12/12 | phase206 |
| 1.3 | A paid invoice / bill / note can't be voided, deleted or lowered below what is settled until its payments are voided or reopened (decided: refuse) | PAY-02 | ✅ (in phase206 suite) | phase206 |
| 1.4 | One goods receipt billed once; one supplier bill number per supplier, case and spaces ignored (decided: block). Old duplicates left as they are | PUR-02, PUR-05 | ✅ staging 9/9 | phase207 |
| 1.5 | Invoice / bill / note total must equal its lines (±0.05) when confirming | SAL-02 | ✅ staging 3/3 | phase208 |
| 1.6 | Manual journals: receivable / payable / advance lines need a customer or supplier; 1300 refused (decided: use a stock adjustment); a direct call can't post a document's source type. The journal screen now blocks the same lines | ACC-01 | ✅ staging 9/9 + direct call refused | phase209 |
| 1.7 | Opening balances (customer, supplier, GL, bank, stock) refused on or before the lock date | ACC-02 | ✅ staging 5/5 | phase210 |
| 1.8 | Two people editing one draft: the later save is told to reload (10 document types; receipts / payments later) | GEN-01 | ✅ staging 3/3 + two-tab browser test | phase211 |

**Step 1 also:** database refusals reach the user as one plain sentence (English: the server's own words naming the documents; Arabic: a translated sentence) via `src/lib/server-refusals.ts`, and the invoice, bill, credit note and debit note views now show a refused void / reopen instead of failing silently.

**Prod apply order:** run `scripts/check-before-phase205.sql` (read-only), then phase205 → 206 → 207 → 208 → 209 → 210 → 211, each with its CHECK query. Then deploy the web app (the screens expect the new messages, but old screens still work with the new SQL).

## Step 2 — Reports tell the truth

**Status 2026-12-15: DONE.** Checked on local staging against the ledger for two companies, English and Arabic:
sales reports = account 4100 and cost of sales, VAT boxes x rate = posted VAT, supplier aging net due = supplier statement.

Found and fixed while checking: sales with no VAT were counted as standard-rated (the invoice editor saves every line
as "standard"), now they follow the product's tax category or are shown in a note outside the boxes; documents paid
above their total vanished from aging, now shown under Advance; VAT on expenses was missing from the tax return's
reconciliation.

**Prod apply order:** after phase211, phase212 → phase213 (same read-only pre-check script covers them).
**Open question (Doc 3):** a credit note for damaged goods credits 5100 twice and leaves the goods in 1300.

2.1 Statements start from the opening balance (RPT-01) · 2.2 VAT return taxable amounts (ACC-03/04) ·
2.3 Openings not counted as sales/purchases (RPT-02) · 2.4 Sales reports net of returns (RPT-03) ·
2.5 Purchases by supplier without VAT, with debit notes (RPT-04) · 2.6 Aging by document (RPT-05) ·
2.7 Health check shows uncleared cheques apart (RPT-06)

## Step 3 — Safety net

**Status 2026-12-15: DONE** on a brand-new throwaway database, the way CI builds it: 88 SQL checks, 934 database tests (1 skipped) and 10 of 10 browser flows pass, plus 1,024 unit tests. Run on this Windows machine; the GitHub run itself happens on the first push.

| # | Item | What it is now |
|---|---|---|
| 3.1 | Posting suites in CI | `scripts/test-stack.mjs` builds an empty Supabase stack from `tests/stack/` (structure + the invented demo company), runs the SQL checks and all suites, then removes it. No secrets |
| 3.2 | Regression suite off production | `npm run test:regressions` uses the test database; production only through `test:regressions:production`, never in CI or the commit hook |
| 3.3 | Applied-migrations record | phase214 + `npm run db:status` |
| 3.4 | Browser smoke tests | `tests/e2e/smoke.spec.ts`, ten jobs on a real build; every request outside this computer is blocked |
| 3.5 | Red rupee test | It expected ₹; since phase143 the code is the default and ₹ is the company's choice. Both are tested |
| 3.6 | CURRENT_PHASE.md | Rewritten |

**Found by the net, and fixed:**
- **Backup missed 18 tables** (salaries, leave, employee documents, exits, received e-invoices, e-way bills…). They are in the backup now.
- **Recording or ignoring a received e-invoice never worked**: the screen's server call was detached from its client and failed before sending. Fixed.
- **A receipt or supplier payment typed quickly became an advance**: when the amount was entered before the open invoices had loaded, nothing was applied and the invoice stayed unpaid. Now it fills when they arrive.
- Arabic: a voided loan's status read "cancel", and the journal's party field showed a long error text as its hint (both languages). Fixed.
- Signed-out grant on two ledger views (no rows came back) and a missing change rule on employee documents → phase215.
- 18 posting tests and about 25 regression checks described old screens or old rules; brought up to date.

**Prod apply order:** after phase213, phase214 → phase215. phase214 stops and names any of phase205–213 that is missing.
**Still open:** a push straight to main is not held back when CI fails (CI reports it afterwards). Rashid can ask Vercel to wait for the checks in the project's settings.

## Step 4 — Code health

**Status 2026-12-15: DONE.** No database change. Checked on local staging: 1,026 unit tests, type check, lint, build, all 33 posting suites, and 96 screens opened in a real browser as a new company. The regression suite has 17 failures there; the previous commit's copy of the suite has the same 17. 16 are old test data in local staging, 1 was an outdated check (fixed). On a brand-new CI database (a copy on other ports): all 934 database tests pass (1 skipped), SQL checks pass, types match, and 9 of the 10 browser flows; the first one ran out of time waiting for the dashboard while the machine was busy with other checks. It is repeated with Step 5.

| # | Item | What it is now |
|---|---|---|
| 4.1 | Database types | `src/types/database.ts` comes from the database: `npm run db:types`. It knew 83 tables; there are 148. CI fails when it is out of date |
| 4.2 | Adapter split | `supabaseAdapter.ts` (9,396 lines) is now one file per module in `src/data/supabase/`, the largest 640 lines. All 680 functions compile to the same code as before |
| 4.3 | Lint to zero | No errors, no warnings, no hidden `any` casts in the screens that had them |
| 4.4 | Lint in CI | `npm run lint` fails on a warning, and is the first check in CI |

**Found on the way, and fixed:**
- **Brands and categories never saved a cleared field** (country, website, description, picture…): the old value stayed.
- The invoice print asked for seven company bank columns that do not exist. Same print as before; the bank details come from Print Settings.
- English text shown to Arabic users: the no-access page, the accounting preview, the entity search and the opening stock page.
- The opening stock warning quoted one company's real figures; now generic.
- About 20 regression checks read the adapter as one file and would have passed without checking anything after the split.

## Step 5 — Security

**Status 2026-12-15: built and verified; 5.5 waits for Rashid.** On a brand-new database: 942 database tests (1 skipped), the SQL checks and 11 of 11 browser flows pass (the one that ran out of time in Step 4 included), and 106 screens, the print pages and the Excel export work with nothing blocked. A practice dump and restore of the test database came back equal.

| # | Item | What it is now |
|---|---|---|
| 5.1 | Content policy enforced | The browser refuses any script, frame or connection the site does not name, so a script slipped into the page cannot run. The browser tests run under the same policy as the live site |
| 5.2 | Spreadsheet library | SheetJS 0.20.3 from its maker (npm's copy stopped at 0.18.5 with two known holes). Old and new read the same test files identically, `.xls` included |
| 5.3 | Package updates | zod 4.6, react-router 7, i18next 26. `npm audit --omit=dev`: 0 known holes in what customers receive |
| 5.4 | Two-step sign-in | Settings → Sign-in security, for any user, by choice. phase216 makes the database refuse a password-only session of a user who switched it on |
| 5.5 | Restore drill | Steps in `docs/DISASTER_RECOVERY.md`, comparison query in `scripts/restore-check.sql`. **Not done yet** |

**The policy would have broken the live site as it was written in report-only:** it blocked the small fonts built into the page (the currency sign among them), brand and category pictures given as a link, and part of Razorpay's payment window. All three are allowed now.

**Prod:** apply phase216 after phase215. Supabase → Authentication → Multi-Factor must have the authenticator app (TOTP) on.
**Lost phone:** Supabase → Authentication → Users → the user → remove the factor. Check who is asking first.
**Not verified:** a real Razorpay payment under the policy (no way to do it locally), and file storage on a real Supabase project (its rule was tested on a stand-in table).
**Still open:** build tools on the developer's machine (vite, vitest, Capacitor's CLI) have known holes that need major upgrades; nothing of them reaches customers. The content policy covers the website, not the Android app. Android versions before 1.0.39 have no code screen: a user who switches two-step on cannot use them.

## Step 6 — Features
6.1 Sales orders + delivery notes + reservation · 6.2 Bank statement import + matching ·
6.3 Void for goods receipts, transfers, adjustments, bills · 6.4 Email invoices / statements ·
6.5 Credit-limit block option · 6.6 Unsaved-changes guard on credit / debit notes

**Status 2026-12-16: built and verified.** On a brand-new database: 57 new SQL checks, 942 database tests (1 skipped), 16 of 16 browser flows (5 new: order to invoice, void a bill, leave a credit note, email, bank statement) and 1,182 unit tests pass. Arabic and phone layouts were looked at for the sales orders.

| # | Item | What it is now | Prod SQL |
|---|---|---|---|
| 6.1 | Sales orders, delivery notes, reservation | Quote → order → deliveries → invoices, each in parts. A confirmed order holds its goods; the invoice screen and the product's stock tab show what is held. Delivering more than was ordered is refused. Nothing is posted until the invoice | phase219 |
| 6.2 | Bank statement | Reconciliation reads an Excel or CSV file from the bank, finds the matching entries and lists what is missing from the books, with a button that opens a filled-in expense or receipt. The person ticks; the file is not stored | phase220 |
| 6.3 | Void | Goods receipts, transfers, adjustments and supplier bills: reason asked, posting and stock taken back on the document's date. Refused when goods have left, a bill is paid, or the period is locked | phase218 |
| 6.4 | Email | Invoice, quote, purchase order and customer statement: save the PDF, then the user's own email app opens with address, subject and text filled in. The user attaches the PDF | — |
| 6.5 | Credit limit | Settings → Company: "warn" (as today) or "block". Blocked for all but company admins, whose override is in the activity log | phase217 |
| 6.6 | Unsaved changes | Leaving a half-written credit or debit note asks first | — |

**Faults found on the way, already in the live product, fixed here:**

| Fault | Effect | Past data |
|---|---|---|
| Bank reconciliation ignored earlier reconciliations | From the second month on the difference could never reach zero | Saved ones are untouched |
| Reconciliation list stopped at 1,000 ledger lines | Older entries were missing on busy accounts | Nothing stored wrongly |
| Reopened bill with a corrected price | Goods sold before they were bought took the average of the old and the new price as cost | Not repaired; look at it if a customer reports it |
| Reopened bill then deleted | Its goods receipt stayed "billed" and could not be billed again | Not repaired |
| Draft invoice made from a quote | Saving the draft lost the link to the quote | Links already lost stay lost |
| Save pressed in the first moment after a form opens | Nothing happened and no message came. Save now waits until pack sizes are loaded | — |

**Prod:** apply phase217, 218, 219, 220 in that order, after phase216. Web goes live after them: the new screens need them.
**Not verified:** a real bank's own statement file (made-up files in several layouts were read), and opening a real email app.

**Decided by Rashid, 2026-12-15**

| Question | Decision |
|---|---|
| When do stock and cost leave for goods delivered before the invoice? | At the invoice, as today. A delivery note posts nothing; the goods stay reserved until invoiced. Doc 3 gets no new posting |
| How are documents emailed? | StockBolt saves the PDF and opens the user's own email app. No sending service, so no proof of sending |
| Who may go over a blocked credit limit? | Company admins only, recorded in the activity log. Starts as "warn only" |
