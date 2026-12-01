# 13 — Remediation roadmap

## Stage 1 — fix now (phase170, staging first, production with approval)
| Issue | Fix | Touches the books? |
|---|---|---|
| **SEC-01 (P0)** | Audit rows for employees and payroll readable only with `payroll.read` | No |
| PR-01 (P1) | One live run per month (void runs excluded) | No |
| LS-01 (P1) | Leave salary refused beyond the available annual-leave balance (policy-covered employees only) | No new entry |
| LS-02 (P2) | Void a paid leave salary: reversal at its own date, days returned | Reversal of an existing Doc 3 P3 entry |
| LOAN-01 (P1), part (a) | Final settlement shows the amount owed and requires an explicit choice | No |

## Stage 2 — needs decisions
| Decision | Question | Options |
|---|---|---|
| **L1** | Recover a leaver's loan inside final settlement? | (a) warn only (stage 1) · (b) offset against gratuity: Dr 2360 / Cr 1450 (new Doc 3 rule) · (c) write-off rule |
| **L2** | Cash repayment / write-off of loans (LOAN-02) | add Doc 3 rules: repayment Dr bank / Cr 1450; write-off Dr expense / Cr 1450 |
| D4 | Payroll accountant / approver role (PR-02) | keep admin-only · add `payroll.approve` · allow a non-admin payroll role |
| D3 | Employee logins for self-service (H4) | free "employee" logins limited to My HR (recommended) |

## Stage 3 — planned phases
H6 exit workflow (EMP-01/02, LOAN-01 b/c) → H4 self-service (LOAN-03, payslips for employees) → HR reports (PR-03) → MB-01 branch-limited HR → H5 attendance.

## Stage 4 — small improvements (P3)
EMP-03 sorting, EMP-04 contact columns, EMP-05 bulk actions, EMP-06 leave card on profile, EMP-07 probation reminder, EMP-08 edit-conflict warning, LV-01 hourly leave, LV-02 request-documents action, LV-03 auto-escalation, LV-04 live badge, LS-03/04.
