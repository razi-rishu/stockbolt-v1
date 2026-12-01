# 06 — Loans and advances audit

> 2026-11-30, local staging. Evidence: G1–G12, V4–V6, X4, X8, screen checks (give, change instalment, void; Arabic, phone).

| Case | Result | Evidence |
|---|---|---|
| Employee requests an advance | **Not available** — only payroll admins create loans (needs self-service, H4) | LOAN-03 (P2) |
| Approval | None; the admin gives the loan directly | LOAN-03 |
| Disbursement (Dr 1450 / Cr bank, `employee_loan`) | Pass | G1, V4 |
| Repayment schedule (monthly instalment) | Pass; instalment editable; plan shown ("about N months") | V5, screen |
| Payroll deduction (proposed on the run, Cr 1450 on confirm) | Pass | G3, G5 |
| Recovery never goes beyond what is owed | Pass | G12 |
| Loan and advance together | Pass: owed 1,600, one combined instalment 550 | X4 |
| Partial or early repayment in cash | **Not available** (only via payroll) | LOAN-02 (P2) |
| Outstanding balance (derived, never stored) | Pass | G2, V4 |
| **Employee leaves with a loan outstanding** | **Loan stays owed (2,000) after final settlement, nothing flags it** | **LOAN-01 (P1)** |
| Cancellation (void before any recovery: reversal posted) | Pass; refused after a recovery | G5, G6, V6 |
| Adjustment / write-off | **Not available** (needs a Doc 3 rule) | LOAN-02 |
| Reconcile to accounting | Owed per employee = loans given − recoveries in confirmed runs = movement on 1450 for those entries | G5, G12 |

## Findings
LOAN-01 (P1), LOAN-02 (P2), LOAN-03 (P2, with H4).
