# 08 — Security and permission audit

> 2026-11-30, local staging. Every rule below was tested against the database through the same API the app uses (not just the screen). Evidence: R1–R15, L6, L19–L20, L25–L26, P15, G11, U7, V7, S1–S2, X1–X2.

## Roles tested
| Brief role | StockBolt set-up used | Employees (no pay) | Pay, bank, payroll | Leave | Approve leave | Process / approve payroll |
|---|---|---|---|---|---|---|
| Company owner | admin | yes | yes | all | any step | yes |
| HR director / HR administrator | **HR officer** (`hr.read` + `hr.write`) | yes, all branches | **no** (R2–R4, R6, R12) | all | any step (F3) | no |
| Branch manager | employee login, set as branch approver | no | no | own branch (calendar, inbox) | branch step | no |
| Department manager | employee login with reports | no | no | own team | manager step | no |
| Payroll accountant | **only possible as admin** | — | — | — | — | PR-02 |
| Employee | employee login (sales role) | no | no | own requests and balance | no (L6) | no |
| Anonymous / other company | — | refused | refused | refused (L20) | refused | refused |

## Results
| Area | Result |
|---|---|
| Salary and bank data in tables and functions | Payroll-only in the database (employees, salary history, runs, lines, components, loans, leave salary) — R2, P15, U7, V7, G11 |
| HR view of employees | Pay and bank fields empty from the database (R3); saves ignore pay, bank, login, manager (R4) |
| Employment history | HR officers get it without salary events or figures (R6) |
| **Audit log** | **Any signed-in user of the company can read every audit row, including salary, allowances, bank name and IBAN written by employee changes (phase164 trigger). Proven as a sales user and as an HR officer: 131 employee rows readable, 8 with pay data.** → **SEC-01 (P0)** |
| Documents and files | Private bucket, per-company path; HR any file of an employee; an employee only their own `leave-` files (L24–L26, R13) |
| Branch restriction | Not available for HR users (MB-01) |
| Employee editing / deactivation | `hr.write` (R4, R7); delete and final settlement admin-only |
| Approval authority | Only the current approver, delegate or HR; never the employee themselves (L6, L17, F2) |
| Two HR users edit the same record | Last save wins silently (X6) → EMP-08 (P3) |
| Static security checks | 312 / 312 pass |

## SEC-01 update (2026-11-30)
phase170 restricts payroll-sensitive audit rows to payroll users; staging matrix M1–M9 and S1–S2 all pass; production exposure measured read-only (0 employee pay rows, 3 payroll-run rows). Details: `17_SEC01_INCIDENT_AND_PHASE170.md`.

## Findings
**SEC-01 (P0)**, PR-02 (P2), MB-01 (P2), EMP-08 (P3).
