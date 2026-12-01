# 05 — Leave salary audit

> 2026-11-30, local staging. Evidence: G9–G10, X9, X10, Leave Salary screen check.

## What "Leave salary" means in StockBolt today
A **cash payment to an employee for annual leave days**, separate from the monthly payroll. Typical GCC use: paying the leave pay before an employee travels, or paying out unused days. It is **not** the monthly payroll and **not** a provision (no monthly accrual of leave liability — decision D2).

- **Days offered:** for employees covered by an active annual-leave policy, the available leave balance (since 2026-11-29); otherwise the old formula, 30 days per year of service minus days already paid.
- **Amount:** days × daily wage — GCC: (basic + allowances) ÷ 30; India: basic ÷ 26 (editable).
- **Posting:** Dr 6100 Salaries / Cr bank or cash (`leave_salary`), period lock applies.
- **Leave ledger link:** days paid that are **not** already approved as leave in the same dates are recorded as **encashment** and reduce the balance; days already approved as leave are not deducted twice (G9, G10).

## Tests
| Case | Result | Evidence |
|---|---|---|
| Eligible employee, amount and posting | Pass | G9, screen |
| Days already taken as leave not deducted again | Pass | G10 |
| Ineligible employee (no policy) | Old formula offered; nothing stops payment | by design |
| Employee on probation | Not restricted; policy "probation allowed" applies to leave requests only | LS-03 (P3) |
| Employee leaving | Can be paid; not offered as part of final settlement | EMP-02 |
| **Paying more days than the balance** | **Accepted; balance went to −30** | **LS-01 (P1)** |
| Duplicate payment of one record | Refused (draft → paid once) | function check |
| Recalculation before payment | Amount re-computed on screen; editable | screen |
| **Reversal of a paid record** | **Impossible: no void; delete and status change refused** | **LS-02 (P2)** |
| Approval step | None (payroll admin pays directly) | LS-04 (P3) |

## Findings
LS-01 (P1), LS-02 (P2), LS-03, LS-04 (P3).
