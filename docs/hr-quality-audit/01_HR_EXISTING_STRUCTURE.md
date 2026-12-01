# 01 — Existing HR structure

> HR quality audit, 2026-11-30. Inventory of what is built, where it lives and who can reach it. Local staging only; production was not touched.

## Navigation (sidebar → HR)
The HR section was assembled on 2026-11-30 from the former "Payroll" section and the separate "Leave" entry. Every page keeps its old address.

| Group | Menu item | Route | Page file | Who sees it |
|---|---|---|---|---|
| — | HR row badge | — | `components/app-layout.tsx` | leave requests waiting for the user (`my_hr_context.pending_approvals`) |
| People | Employees | `/payroll/employees`, `/payroll/employees/:id` (`?edit=1`, `/new`) | `payroll/employees.tsx`, `payroll/employee-360/*` | `hr.read` |
| Leave | Leave (My leave · Approvals · Calendar · All requests) | `/leave` | `leave/leave-page.tsx`, `my-leave.tsx`, `approvals.tsx`, `calendar.tsx`, `hr-requests.tsx` | anyone linked to an employee; tabs by role |
| Leave | Leave settings | `/leave/settings` | `leave/leave-settings.tsx`, `settings-*.tsx` | `hr.read` (changes `hr.write`) |
| Payroll | Payroll runs | `/payroll/runs`, `/payroll/runs/:id` | `payroll-runs.tsx`, `payroll-run-editor.tsx`, `run-line-breakdown.tsx` | `payroll.read` (admins) |
| Payroll | Leave salary | `/payroll/leave-salary` | `leave-salary.tsx` | `payroll.read` |
| Payroll | Loans and advances | `/payroll/loans` | `loans-page.tsx`, `loans-table.tsx`, `loan-modals.tsx` | `payroll.read` |
| Payroll | Payroll by branch | `/payroll/branch-cost` | `branch-cost.tsx` | `payroll.read` |
| Payroll | Payroll settings | `/payroll/settings` | `payroll-settings.tsx` | `payroll.read` |
| (no menu) | Payslips (print) | `/print/payslips/:runId[?employee=]` | `payroll/payslips/*` | `payroll.read` |

## Permissions
| Permission | Grantable to non-admins? | Gives |
|---|---|---|
| `payroll.read / payroll.write` | **No** — admin only since phase131 | everything, including pay and bank data |
| `hr.read / hr.write` (phase169) | Yes (role "HR officer" or any custom role) | people without pay, documents, leave |
| none (employee login) | — | own leave; managers and branch approvers act on their team's requests |

## Database (all `company_id` + RLS)
| Area | Tables | Main functions |
|---|---|---|
| Employees | `employees`, `employee_events` (history), `employee_documents`, `audit_logs` | `hr_employees`, `hr_save_employee`, `employee_history`, `import_employees`, team functions (manager, login) |
| Leave | `hr_settings`, `holidays`, `leave_types`, `leave_policies`, `leave_requests`, `leave_request_steps`, `leave_ledger` (append-only) | `submit_leave`, `act_on_leave`, `resubmit_leave`, `cancel_leave`, `record_leave`, `adjust_leave_balance`, `leave_balance`, `leave_inbox`, `leave_calendar`, `my_leave`, `my_hr_context`, `install_leave_template` |
| Payroll | `payroll_runs`, `payroll_run_items` (branch + calc), `payroll_line_components`, `salary_components`, `employee_salary` (history) | `build_payroll_run`, `confirm_payroll_run`, `pay_payroll_run`, `void_payroll_run`, `set_employee_salary` |
| Leave salary | `leave_salary_payments` | `pay_leave_salary` (Dr 6100 / Cr bank), trigger `leave_salary_payments_ledger` |
| Loans | `employee_loans` | `give_employee_loan` (Dr 1450 / Cr bank), `void_employee_loan`, `employee_loan_balance`, `_loan_due` |
| Exit | — | `settle_gratuity` (Dr 2360 / Cr bank, optional deactivate) |

Posting functions run as `ledger_writer`; every journal balances (`je_must_balance`); payroll periods lock (`tg_payroll_period_lock`).

## Test data used by this audit
- **HR QA Trading LLC** (created 2026-11-30 for this audit): 1 legal entity, Head Office 20, Branch A 30, Branch B 25, Branch C 25 = 100 employees (+ owner record), 8 departments, 7 employment types, 3 joiners in 2026 per branch (one mid-November).
- **HR Sim Trading LLC** (from H1–H3): used for screen checks and performance (≈130 employees after earlier tests).
