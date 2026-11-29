# H3.9 — HR role without salary: design

> 2026-11-29. Option A chosen by Rashid; R1–R4 accepted as recommended. **Built: phase169** (staging, not yet on production).

## What is true today
- Every HR and payroll screen and table is guarded by `payroll.read` / `payroll.write`.
- Since phase131, `payroll.*` is **admin only**: no role and no per-user override can open it (`has_perm()` returns false for non-admins). So today **only admins can do any HR work** — a company cannot let an HR officer manage people and leave without also making them an admin (who then sees every salary and bank account).
- Salary, allowances and bank details are columns on `employees`. Anyone allowed to read that table can read them through the API, whatever the screen hides.

## What Option A builds
Two new permissions, grantable like any other (custom roles, per-user override). They are **not** admin-only:

| Permission | Gives |
|---|---|
| `hr.read` | Employee directory and profile **without pay**; employment history **without salary changes**; employee documents and files; all leave (requests, balances, calendar, settings to look at) |
| `hr.write` | Add and edit employees' **non-pay** fields, import employees (salary columns ignored), upload/remove documents, approve leave as HR, record and adjust leave, leave settings, holidays, branch approvers |

`payroll.read` / `payroll.write` stay admin-only and keep everything they give today. An admin passes every check, so **nothing changes for admins or for existing companies.**

Never visible with `hr.*` alone: basic salary and allowances, bank name / IBAN / routing code / pay method / MOL id, salary history and components, payroll runs and lines, payslips, loans, leave salary payouts, gratuity, payroll settings, branch payroll cost.

## How the database enforces it (not only the screen)
1. **Reading employees:** the `employees` table stays payroll-only. HR reads through a new view `employees_hr` with every column except the pay and bank ones, filtered to the caller's company and to `hr.read OR payroll.read`. (A deliberate definer view with an explicit company filter, documented in the migration — not the `security_invoker` trap, which is about views that should run as the caller.)
2. **Writing employees:** a new function `hr_save_employee(id, fields)` that accepts a fixed list of non-pay fields only, needs `hr.write` (or `payroll.write`), and runs the same history and audit triggers. New employees created by HR start with zero salary; an admin sets pay later. HR cannot change pay through any path.
3. **History:** salary events are hidden from `hr.*`, and salary figures are removed from the "joined" and "baseline" events they see.
4. **Leave, documents, files, import, team list:** about 20 existing checks change from "payroll" to "payroll or HR". They are patched from the live function bodies (the same safe method as phase168), with a dry run on production before applying.
5. **Leave salary payouts** stay payroll-only.

## Screens
- Settings → Roles: the two new permissions appear under a new "HR" group, so a custom role "HR officer" can be made.
- Menu: **Employees** and **Leave** show for `hr.read`; Payroll runs, Loans, Leave salary, Payroll settings and Payroll by branch stay admin-only.
- Employee profile and edit form for an HR user: no Pay, Bank, Salary history, Loans or Payroll history sections; the directory has no salary or package column, and its Excel export leaves pay out.

## Tests (staging)
- An HR-officer user: sees people, documents, leave; edits a phone number and a branch; approves leave as HR.
- The same user **cannot** read any pay or bank field through the API (direct `employees` select, view, history, import, save function), cannot see runs, loans or payslips.
- Admin: every existing suite still passes (phase163, H1, L1–L26, P/G/U/V suites).
- Sales user: still sees nothing of HR.

## Decisions to confirm
| ID | Question | Recommendation |
|---|---|---|
| R1 | Should HR see the employee's bank details (IBAN)? | **No** — fraud-sensitive; admins only |
| R2 | Should HR be able to deactivate an employee? | **Yes** (it ends leave accrual; payroll still needs an admin for final settlement) |
| R3 | Ship a ready-made "HR officer" role, or let each company make one? | **Ship one** (hr.read + hr.write), off until an admin assigns it. Reports were left out: `reports.read` opens the financial reports too. |
| R4 | Should a manager (no HR right) see their own team's profiles? | **Not now** — that is self-service (H4) |

## As built (2026-11-29)
- **Not every place the design named could be opened to HR:** branch approvers (Leave settings) are stored on the branch, which needs settings rights, so that card stays read-only for an HR officer without settings.write. Deleting an employee, final settlement and work roles (sales / purchasing) stay admin-only.
- **Staging tests:** R1–R15 (HR officer, sales user, anonymous, admin) and F1–F4 (employee → manager → HR officer leave chain) pass. U, V and G payroll suites pass as admin. Screens were checked signed in as an HR officer (menu, directory without pay columns, profile and edit without pay, save keeps salary, leave tabs, payroll runs refused) and as admin (unchanged).
