# 07 — Multi-branch audit

> 2026-11-30, local staging. Companies: HR QA Trading LLC (HO 20 / A 30 / B 25 / C 25) and HR Sim Trading LLC.

| Check | Result | Evidence |
|---|---|---|
| Company-wide payroll | Pass: run totals = 6100 / 2350 postings for every run | 04 §G |
| Branch-wise payroll (Payroll by branch) | Pass: HR Sim Jan–Jul 2027 total 6,949,998.62 = 6100 posted, to the cent; QA runs reconcile run by run | earlier H3 test + 04 §G |
| Department-wise payroll | **No report** (department exists on the employee, not kept on the run line) | PR-03 (P3) |
| Transfer during the payroll period | The line keeps the branch at build time; Recalculate takes the current branch | P8, X3 |
| Historical branch reporting | Past lines keep their branch; transfers never move past cost | P8 |
| Runs before branches were kept on lines | Shown as "No branch recorded" | report note |
| Branch totals add to the consolidated total | Pass (report total = sum of branch rows + company gratuity) | report |
| Branch approvers for leave | Pass (chain step "branch approver"; branch calendar view) | L18 |
| **Branch-scoped HR users** (an HR officer for one branch only) | **Not supported**: `hr.read` sees every branch | MB-01 (P2) |
| Branch manager sees own branch's people and leave | Leave: yes (calendar, approvals). Employee records: only with `hr.read`, then all branches | MB-01 |

## Findings
MB-01 (P2), PR-03 (P3).
