# 10 — Real-world scenario results

> 2026-11-30, local staging, HR QA Trading LLC (100 employees, 4 locations, 8 departments) unless noted.

## Monthly cycle (brief part 5)
| Step | Result | Evidence |
|---|---|---|
| 1 HR reviews records | Pass (admin and HR officer) | directory, R3 |
| 2 Branch managers review their workforce | Leave side only (calendar, approvals); no branch-limited employee view | MB-01 |
| 3–4 Employees apply, managers approve or reject | Pass | L5–L10, F1–F3 |
| 5 HR verifies balances | Pass | L9, L12, X9 |
| 6 Attendance | Not built (H5) | — |
| 7 HR processes payroll (100 employees) | Pass | P0–P13 |
| 8 Payroll accountant checks | Breakdown per line ("How"), payslips; role must be admin | PR-02 |
| 9 Authorised approval | Approvals rules (phase147) when configured | — |
| 10 Payslips | Pass (EN + AR) | payslip tests |
| 11 Payments recorded | Pass | Y1 |
| 12 Accounting reconciled | Pass, to the cent | 04 §G |
| 13 Branch payroll report | Pass | 07 |

## Edge cases (brief part 6)
| # | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| 1 | Insufficient balance | refused with figures | refused (L12) | Pass |
| 2 | Same leave twice | refused | refused as overlap (L11) | Pass |
| 3 | Overlapping leave | refused | refused (L11); two different half days allowed | Pass |
| 4 | Cancel approved leave | HR only, reason, days back | as expected (L15, F4) | Pass |
| 5 | Manager unavailable | delegate or HR acts | delegation (L17); HR any step | Pass |
| 6 | Manager changes branch | waiting request still has an approver | stays with the named approver (X2) | Pass |
| 7 | Transfer during approved leave | leave stays; history records transfer | as expected (X3, after correcting the probe's own count) | Pass |
| 8 | Mid-month joiner | prorated | 16/30 (P2) | Pass |
| 9 | Resigns before payroll approval | paid to last working day | paid to the **deactivation click date** (P14) | Partial — EMP-01 |
| 10 | Salary change while processing | Recalculate uses it; confirmed months protected | as expected (P3, P13) | Pass |
| 11 | Recalculate after approval | refused | refused (P13) | Pass |
| 12 | Loan and advance together | both owed, one instalment | owed 1,600, instalment 550 (X4) | Pass |
| 13 | Unpaid leave | deducted | 3 × 4,500 / 30 = 450 (P4) | Pass |
| 14 | Absent without approval | flagged | no attendance module (H5) | Not applicable |
| 15 | Documents expire | alert | alerts on list and profile (phase163 E-suite) | Pass |
| 16 | Duplicate employee IDs | refused | refused on save and import (X5) | Pass |
| 17 | Two HR users edit one employee | conflict warning | last save wins silently (X6) | **Fail — EMP-08** |
| 18 | Deactivate with payroll history | history kept | kept (X7) | Pass |
| 19 | Outstanding loan at final settlement | recovered or flagged | still owed 2,000, nothing flags it (X8) | **Fail — LOAN-01** |
| 20 | Branch manager reads salaries | refused | refused in tables and functions; **but readable through the audit log** (S1–S2) | **Fail — SEC-01** |

## Further probes
| Probe | Result |
|---|---|
| Badge count up and down for the approver (X1) | Pass |
| Leave salary beyond balance (X9) | **Fail — LS-01** (accepted, balance −30) |
| Reverse a paid leave salary (X10) | **Fail — LS-02** (no way to reverse) |
| Pay run, duplicate payment, duplicate run, void (Y1–Y4, Y6–Y7) | Pass |
| Re-run a voided month (Y5) | **Fail — PR-01** |
