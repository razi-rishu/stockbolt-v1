# 04 — Payroll audit

> 2026-11-30, local staging, HR QA Trading LLC. Evidence: P0–P16 (16 pass; P14 failed only because the test assumed it ran on the 28th — behaviour correct, test corrected), G1–G12 (12/12), U1–U8 (8/8), V1–V8 (8/8), payslip unit tests (3/3), payment probe Y1–Y7 (6 pass, **Y5 fail = PR-01**), ledger reconciliation below.

## A. Salary structure
| Element | Supported | How |
|---|---|---|
| Basic, housing, transport, other | Yes | employee salary + dated history (`employee_salary`) |
| Food, communication, commission, incentives | Yes, as **salary components** (fixed or % of basic, earning or deduction, prorated or not) | P6, U1 |
| Overtime, bonus | Yes, typed on the run line and kept through Recalculate | P9, U5 |
| Deductions | Yes, typed or from leave / components | P4, P5 |
| Salary advances, loan instalments | Yes, proposed from the loan schedule | G3, X4 |
| Unpaid leave deduction | Yes, ÷30 / calendar / working days; full package or basic | P4, P10, P11 |

## B. Processing (100 employees)
| Case | Result | Evidence |
|---|---|---|
| Normal salary (98 unchanged employees exactly as before) | Pass | P7 |
| Mid-month joiner (16th → 16/30) | Pass | P2 |
| Leaver (paid to the deactivation day) | Pass — but the day is the day someone clicks Deactivate, not an entered last working day | P14, EMP-01 |
| Salary revision mid-month (one month in total) | Pass | P3 |
| Paid, unpaid, medical (pay bands) | Pass | P4, P5 |
| Overtime, bonus, advance and loan deduction | Pass | P9, G3, X4 |
| Branch transfer (branch kept on each line) | Pass | P8 |
| Adjustment and Recalculate (draft only) | Pass | U3–U5, P13 |
| Approval | Via the Approvals rules (phase147) when a rule exists | earlier suites |
| Payslips (EN + AR) — sum of 117 payslips = run net | Pass | payslip tests + screen check |
| Payment recording | Pass | Y1 |
| Payment reversal (void paid run: both entries reversed) | Pass | Y4 |
| **Re-run a voided month** | **Fails: "already used"** | **PR-01 (P1)** |

## C. Controls
| Control | Result |
|---|---|
| Duplicate payroll for a month | Refused (Y3) |
| Duplicate payment | Refused (Y2) |
| Locked periods | Payroll posting checks the period lock (phase131); confirmed runs cannot be rebuilt; a salary cannot reach back into a confirmed month (P13) |
| Corrections | Void (with reason) then re-run — **blocked by PR-01** |
| Audit history | Confirm, pay and void written to the audit log (Y6) |
| Status | Draft → confirmed → paid → void |
| Employee count and branch allocation | Lines = paid employees; branch on every line (P8) |
| Approval permissions | Payroll is admin-only (phase131). A separate "payroll accountant" or "payroll approver" role does not exist (PR-02, P2 — decision D4) |

## G. Accounting (reconciled on the QA company)
| Run | Lines | Branches | Lines + gratuity | Posted to 6100 | Net | Posted to 2350 |
|---|---|---|---|---|---|---|
| 2026-10 | 103 | 4 | 918,176.22 | 918,176.22 | 869,707.26 | 869,707.26 |
| 2027-02 | 106 | 4 | 934,456.90 | 934,456.90 | 884,625.00 | 884,625.00 |
| 2027-03 | 107 | 4 | 888,025.00 | 888,025.00 | 887,625.00 | 887,625.00 |
| 2027-04 | 107 | 4 | 920,604.80 | 920,604.80 | 887,625.00 | 887,625.00 |

Every journal balances; trial balance of the company = 0.00 after all tests. Loan recoveries credit 1450; gratuity accrual credits 2360; payment Dr 2350 / Cr bank.
Branch expense allocation is reported from the run lines (Payroll by branch) and reconciled to 6100; the ledger itself carries no branch (decision P6).

## Findings
PR-01 (P1), PR-02 (P2), PR-03 (P3: no department-wise payroll report — see 07).
