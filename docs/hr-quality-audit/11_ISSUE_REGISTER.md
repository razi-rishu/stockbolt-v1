# 11 — Issue register

> 2026-11-30. P0 critical security / data / money · P1 core HR or payroll workflow failure · P2 important functionality · P3 minor. All reproduced on local staging; "Production?" says whether the same code is live.

## Summary
| ID | Module | Sev | Title | Production? | Status |
|---|---|---|---|---|---|
| SEC-01 | Security | **P0** | Any user can read salaries and bank details through the audit log | Rule yes; **no employee pay rows exist on production yet** (3 payroll-run total rows) — see 17 | **Fixed — phase170 applied and verified on production 2026-12-01** |
| PR-01 | Payroll | P1 | A voided payroll month can never be run again | Yes | **Fixed — phase171 applied on production 2026-12-01** |
| LS-01 | Leave salary | P1 | Leave salary can pay more days than the leave balance | Yes | **Fixed — phase171 applied on production 2026-12-01** |
| LOAN-01 | Loans / exit | P1 | Final settlement leaves an outstanding loan owed and unflagged | Yes | **Warning live on production (phase171, 2026-12-01)**; L1 decided 2026-12-09 (final salary, then gratuity) — recovery built in phase183, staging |
| EMP-01 | Employees | P1 | No resignation / termination record or last working day | Yes | Fixed in phase183 (H6), staging |
| EMP-02 | Employees | P1 | Final settlement covers gratuity only | Yes | Fixed in phase183 (H6), staging: leave, gratuity, loan, login in one settlement |
| LS-02 | Leave salary | P2 | A paid leave salary cannot be reversed | Yes | **Fixed — phase171 applied on production 2026-12-01** |
| LOAN-02 | Loans | P2 | No cash repayment, early settlement or write-off | Yes | Open |
| LOAN-03 | Loans | P2 | Employees cannot request an advance; no loan approval | Yes | Open (H4) |
| PR-02 | Payroll | P2 | No non-admin payroll accountant / approver role | Yes | Open (D4) |
| MB-01 | Multi-branch | P2 | HR access cannot be limited to one branch | Yes | Open |
| EMP-03 | Employees | P3 | Directory columns cannot be sorted | Yes | Open |
| EMP-04 | Employees | P3 | Phone and email not shown in the directory | Yes | Open |
| EMP-05 | Employees | P3 | No bulk actions (transfer, deactivate) | Yes | Open |
| EMP-06 | Employees | P3 | Leave balances not shown on the profile | Yes | Open |
| EMP-07 | Employees | P3 | No probation-end reminder or "confirm" action | Yes | Open |
| EMP-08 | Employees | P3 | Two people editing one employee: last save wins silently | Yes | Open |
| LV-01 | Leave | P3 | No hourly leave | Yes | Open |
| LV-02 | Leave | P3 | No separate "request documents" action | Yes | Open |
| LV-03 | Leave | P3 | Overdue requests are flagged, not reassigned | Yes | Open |
| LV-04 | Leave | P3 | Another user's approval reaches the badge only on refresh (≤ 1 min) | Yes | Open |
| LS-03 | Leave salary | P3 | No probation rule for leave salary | Yes | Open |
| LS-04 | Leave salary | P3 | No approval step for leave salary | Yes | Open |
| PR-03 | Payroll | P3 | No department-wise payroll report | Yes | Open |
| SEC-02 | Security | P2 | Any signed-in user can insert (forge) audit rows for their own company | Yes | Open (found during SEC-01 review) |

Test-only problems found and corrected (not product defects): P14 assumed it ran on the 28th; R-suite looked for employee code HS030; X3 probe counted history before its second change.

---

### SEC-01 — Salaries and bank details readable by any user through the audit log (P0)
- **Module:** security / audit log · **Production:** yes.
- **Reproduce:** sign in as a sales user (or an HR officer) → `select old_data, new_data from audit_logs where entity_type = 'employee'`, or open Reports → Audit log.
- **Expected:** pay and bank data visible to payroll users only.
- **Actual:** 131 employee audit rows readable; 8 contain `basic_salary`, allowances, `bank_name`, `iban`, `mol_id` (S1, S2).
- **Evidence:** `h3i.ts` S1/S2; policy `audit_logs_select = company_id = current_user_company_id()` (no permission check).
- **Impact:** every salary change in the company is visible to every user; defeats phase131 (payroll admin-only) and phase169 (HR without salary).
- **Root cause:** phase164's employee history trigger writes pay and bank values into `audit_logs`, whose read rule only checks the company.
- **Correction:** restrict reading of employee (and payroll) audit rows to `payroll.read`; other audit rows unchanged. No audit row deleted or edited.
- **Verify:** S1/S2 pass (0 pay rows for sales user and HR officer); admin still sees all; Reports → Audit log still works for its users.

### PR-01 — A voided payroll month cannot be run again (P1)
- **Reproduce:** confirm (and pay) a run → Void with a reason → create a new run for the same month.
- **Expected:** a new run for that month is allowed once the old one is void.
- **Actual:** "That value is already used by another record" (Y5).
- **Impact:** after correcting a mistake by voiding, the company cannot pay that month through payroll at all.
- **Root cause:** unique constraint `(company_id, period_year, period_month)` includes void runs.
- **Correction:** replace with a unique index on the same columns **where status <> 'void'**.
- **Verify:** Y5 passes; Y3 (second live run refused) still passes.

### LS-01 — Leave salary beyond the balance (P1)
- **Reproduce:** employee with an annual-leave policy, 249 days available → leave salary for 279 days → Pay.
- **Expected:** refused when the days not already taken as leave exceed the available balance.
- **Actual:** paid; balance became −30 (X9).
- **Impact:** over-payment, negative leave balances; books show the expense with no check.
- **Root cause:** `pay_leave_salary` never checks the leave ledger.
- **Correction:** for employees covered by an annual-leave policy, refuse when encashed days > available balance (days already approved as leave in the same dates are excluded, as the ledger trigger does). Employees without a policy keep today's behaviour.
- **Verify:** X9 passes; G9/G10 still pass.

### LOAN-01 — Final settlement ignores an outstanding loan (P1)
- **Reproduce:** give a 2,000 loan → final settlement (gratuity 1,000, deactivate).
- **Expected:** the loan is recovered from the settlement or at least shown and acknowledged.
- **Actual:** employee deactivated, 2,000 still owed, no warning (X8).
- **Impact:** company loses track of money owed by leavers; 1450 carries dead balances.
- **Root cause:** `settle_gratuity` and the settlement screen do not look at loans.
- **Correction (needs decision L1):** (a) show the amount owed and require a choice before settling; (b) recover it inside the settlement — needs a Document 3 rule (Dr 2360 / Cr 1450 for the part offset); (c) write-off rule (Dr expense / Cr 1450).
- **Verify:** X8 passes under the chosen rule.

### EMP-01 / EMP-02 — Exit is only "deactivate" and "pay gratuity" (P1)
- **Actual:** no resignation or termination record, reason, notice period or last working day; payroll and leave stop on the day someone clicks Deactivate (P14); settlement pays gratuity only — no final salary days, leave encashment or loan recovery.
- **Correction:** the exit workflow planned as **H6** (resignation → notice → last working day → final settlement combining salary to the last day, leave encashment, gratuity, loan recovery → deactivation), using existing engines.
- **Verify:** lifecycle steps 9–11 in `02_EMPLOYEE_AUDIT.md` pass.

### LS-02 — Paid leave salary cannot be reversed (P2)
- **Actual:** no void; delete and status change refused (X10). **Correction:** `void_leave_salary(id, reason)` reversing the journal at its date and giving the days back (the ledger trigger already handles `void`). **Verify:** X10 passes, TB 0.

### LOAN-02 — No cash repayment / write-off (P2)
Needs Document 3 rules (repayment Dr bank / Cr 1450; write-off). **Verify:** owed balance drops by the repayment; ledger balances.

### LOAN-03 — No employee request or approval for advances (P2) — with self-service (H4).
### PR-02 — No payroll accountant / approver role (P2) — decision D4 (`payroll.approve`, and whether payroll stays admin-only).
### MB-01 — Branch-limited HR (P2) — `hr.read` per branch; reuses the branch-restriction model.
### EMP-03 … PR-03 (P3)
Small screen improvements; reproduction is "look for the feature"; correction and verification listed in `13_REMEDIATION_ROADMAP.md`.
