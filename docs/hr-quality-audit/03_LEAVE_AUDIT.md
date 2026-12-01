# 03 — Leave audit

> 2026-11-30, local staging, HR QA Trading LLC (fresh company). Evidence: suite L1–L26 (**26/26 pass**), F1–F4 (4/4, HR officer final approval), R8, edge probes X1–X3.

## A. Leave types
The "standard" and "UAE mainland" templates add 12 types: annual, sick, emergency, unpaid, maternity, parental (paternity is covered by parental), bereavement, marriage, study, hajj, compensatory off, special. HR can add company-defined types (code, name, Arabic name, paid / partly paid / unpaid, limited by balance, document needed, half day, max days per request, one gender only). Country values arrive **switched off and marked "check before use"** (L1) — nothing is assumed for any country.

## B. Settings an administrator can change
| Setting | Supported | Evidence |
|---|---|---|
| Type, entitlement, annual or monthly accrual, service bands | Yes | L3 |
| Opening balance, adjustments (+/−, reason required) | Yes | L21 |
| Carry-forward cap and expiry after N months | Yes | L22 |
| Maximum balance | Yes (policy field) | engine |
| Probation eligibility, minimum service | Yes | engine checks |
| Paid / partly paid (pay bands) / unpaid | Yes | P4, P5 in payroll |
| Half day | Yes | L13 |
| Hourly leave | **No** | LV-01 (P3) |
| Weekend days, public holidays (company or branch) | Yes | L4 |
| Document required / above N days | Yes | L14 |
| Approval chain (manager, branch approver, HR — any combination) | Yes | L5, rules card |
| Scope by country, branch, employment type, department (most specific wins) | Yes | engine |

## C. Applications
| Case | Result | Evidence |
|---|---|---|
| Single day, several days, working-day count (weekend + holidays skipped) | Pass | L4, L5 |
| Half day (0.5; refused on a weekend) | Pass | L13 |
| Medical with certificate; refused without it at final approval; return → resubmit → attach → approve | Pass | L14, L24 |
| Emergency, unpaid (no balance limit) | Pass | L16 |
| Overlapping or duplicate dates | Refused | L11 |
| More than the balance | Refused with figures | L12 |
| Withdrawal (pending), cancellation of approved leave (HR, reason, days return) | Pass | L15, F4 |
| Rejection | Pass | approvals screen; engine |

## D. Approvals
| Case | Result | Evidence |
|---|---|---|
| Employee → manager → branch approver → HR (configurable) | Pass | L5, L8, L9, F2–F3 |
| Approve / reject / return for correction / delegate | Pass | L8–L10, L14, L17 |
| "Request documents" | Covered by **Return for changes** with a note; no separate action | LV-02 (P3) |
| Manager unavailable | Delegation; HR can act at any step | L17 |
| Manager changes branch while a request waits | Request stays with the approver named at submission | X2 |
| Duplicate approval | Refused, no double deduction | L10 |
| Unauthorised approval (colleague, self) | Refused | L6 |
| Overdue requests | Flagged after N days; **not automatically reassigned** | LV-03 (P3) |

## E. Balance engine
Balance = opening + accrual + adjustments − expired − taken − encashed, from an append-only ledger, never stored. Booked leave counts at once; only earned days can be booked.

| Case | Result |
|---|---|
| New and mid-year joiners | Accrual from the joining date (L3) |
| Probation | Policy flag refuses leave during probation |
| Branch transfer | Balance follows the person (ledger is per employee) |
| Employment-type change | Next accrual uses the policy that matches the new type |
| Leaver | Accrual stops on deactivation day (engine) |
| Unpaid leave, half days, overlaps | L13, L16, L11 |
| Reconcile balance to history | `leave_balance` equals the sum of ledger rows (checked in X9: 249 days) |
| **Leave salary paid beyond the balance** | **Accepted, balance went to −30** | **LS-01 (P1)** |

## F. Badge ("waiting for you")
| Check | Result | Evidence |
|---|---|---|
| Correct count for the approver; up on submit, down after approval | Pass, no duplicates | X1 (manager 0 → 1 → 0) |
| Updates after the user's own approve / reject / withdraw | Yes (the pages refresh it) | code: every leave action refreshes `hr-context` |
| Branch / permission aware | Yes: counts only requests where the user is the current approver or delegate; HR sees all | X1, `my_hr_context` |
| Another user's action | Shown within about a minute or when the window regains focus | LV-04 (P3) |

## Findings
LS-01 (P1, shared with leave salary); LV-01 … LV-04 (P3).
