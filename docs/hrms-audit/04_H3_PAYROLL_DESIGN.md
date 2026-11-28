# H3 — Payroll upgrade: design and decisions

> 2026-11-28. Plan only; nothing built. Based on the live payroll code on staging (confirm_payroll_run, pay_payroll_run, void_payroll_run, pay_leave_salary, settle_gratuity) and Document 3 Part P.

## What payroll does today
- A run copies each employee's basic + housing + transport + other; HR types overtime, bonus, deductions and loan repayment per line.
- **Confirm** posts Doc 3 P1: Dr 6100 (gross − deductions) and Dr 6100 gratuity accrual / Cr 1450 loan recovery, Cr 2360 gratuity, Cr 2350 net. **Pay** posts P2: Dr 2350 / Cr bank. **Void** reverses at the voucher date. Approvals (phase147) and the period lock (phase131) apply.
- **Gratuity accrual is inside confirm** and uses the UAE limited-contract formula (21 / 30 days of basic per year) for every company, whatever its country (issue HR-03).
- **Loans:** a recovery credits 1450, but nothing ever posts the loan being given (no screen, no engine, no Doc 3 rule). The `employee_loans.balance` column is a stored figure (Rule 1 risk, HR-09).
- No payslips, no proration, no link to leave, no salary history, no branch figure on payroll.

## What H3 builds (in order)
| Step | Change | Touches the books? |
|---|---|---|
| H3.1 | **Salary history**: `employee_salary` rows with an effective date (basic + allowances + custom components). A raise is a new row; the employee record keeps showing the current salary. | No |
| H3.2 | **Salary components**: company-defined earnings and deductions (food, communication, commission…), fixed or % of basic. Stored per run line in `payroll_line_components` for the payslip. They post inside the existing P1 lines (earnings in gross, deductions in deductions). | No new accounts or rules |
| H3.3 | **Run builder** (database): for each employee in payroll, salary in force for the month, **prorated** for joiners and leavers, **unpaid days from approved leave** (and partly-paid sick days from the policy pay bands), loan instalments due. Every figure shows where it came from; HR can still add a labelled manual adjustment. Confirm/pay/void unchanged. | Same P1/P2 entries |
| H3.4 | **Payslips**: per employee per run, English and Arabic, printable/PDF; an employee sees only their own (needs self-service login, H4). | No |
| H3.5 | **Loans and salary advances**: screen, instalment schedule, balance derived from the ledger (1450) and recoveries, never stored. | **Yes — needs decision P4** |
| H3.6 | **Gratuity by country rule** instead of the UAE formula everywhere. | **Yes — needs decision P5** |
| H3.7 | **Branch payroll cost**: each run line keeps the employee's branch at the time; a report by branch that adds up exactly to the 6100 posted. | No (decision P6) |
| H3.8 | **Leave Salary** reads the leave ledger (H2) instead of 30 days × years; paying leave salary for days records them as encashed. | Same P3 entry |
| H3.9 | HR role **without salary** (after salary has its own table) | No |

## Decisions needed
| ID | Question | Options | My recommendation |
|---|---|---|---|
| **P1** | How is one day's pay worked out for part months and unpaid leave? | (a) monthly pay ÷ 30 · (b) ÷ calendar days of that month · (c) ÷ working days | A company setting, default **÷ 30** (common GCC practice; India often uses ÷ 26 or calendar days). Not hard-coded. |
| **P2** | Unpaid leave is deducted from… | (a) basic only · (b) basic + all allowances | A company setting, default **(b) full package**. |
| **P3** | Partly-paid sick leave (e.g. UAE 15 full, 30 half, 45 unpaid) | (a) deduct automatically from the policy pay bands, counted per leave year · (b) HR enters it by hand | **(a)**, shown on the line so HR can see and override. |
| **P4** | Loans and salary advances need a new posting rule (Doc 3 has none). | New **Doc 3 P5**: giving a loan = Dr 1450 Employee Advances / Cr Bank or Cash; recovery stays P1 (Cr 1450). | **Add P5** exactly as written. Existing manual journals to 1450 are untouched. |
| **P5** | Gratuity accrual for companies outside the UAE. Today an Indian company accrues UAE gratuity every month. | (a) keep as is · (b) company gratuity rule: UAE (as today), India (Payment of Gratuity Act: 15/26 of last salary per year of service, after 5 years), or **none** until HR chooses | **(b)**. UAE companies: no change. Non-UAE companies: accrual **stops** on new runs until HR picks a rule — past runs and the 2360 balance are not touched. Needs a Doc 3 P1 note. |
| **P6** | Branch payroll cost (was D5: branch on ledger lines) | (a) add a branch column to the general ledger for payroll lines (changes a core table) · (b) keep the branch on each run line and report from there, reconciled to 6100 | **(b)** — same answer for managers, no change to the ledger. Branch on the ledger is a company-wide decision for later. |

## Safety
- Additive migrations; confirm/pay/void keep their Doc 3 entries; runs already confirmed are never recalculated.
- A run built by H3.3 must give **exactly** today's figures for an employee with no leave, no part month and no new components (regression test on the 100-employee company).
- Run totals = journal; payslip totals = run line; branch report total = 6100 posted; employees see only their own payslip.
