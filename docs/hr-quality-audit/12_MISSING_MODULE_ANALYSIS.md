# 12 — Missing module analysis

> Assessed only after auditing what exists. Recommendation: **no new top-level menus**; extend the HR section.

| Module | Business need | Depends on / feeds | Fits an existing page? | New menu item? | Database | Security | Complexity | Priority |
|---|---|---|---|---|---|---|---|---|
| **Employee exit & final settlement (H6)** | Resignations and terminations happen every month; today the leaving date is a click date and money owed is missed (EMP-01, EMP-02, LOAN-01) | payroll (last days), leave (encashment), loans, gratuity | Profile action "Start exit" + settlement screen | No (People → Employees) | `employee_exits` (reason, notice, last working day, status) + settlement lines | `hr.write` to start, payroll to settle | Medium | **1** |
| **Employee self-service (H4)** | Employees need their own payslips, balances and requests without HR | payslips, leave, loans (advance requests) | "My HR" page for employee logins | One item for employees ("My HR") | read functions limited to `_my_employee()`; login per employee (decision D3) | own records only | Medium | **2** |
| **HR reports & analytics** | Headcount, joiners/leavers, department payroll, leave liability, document expiry | all HR data | Reports → HR group | No (inside Reports) | read-only functions | `hr.read` / payroll | Low–medium | 3 |
| **Attendance & shifts (H5)** | Absence without approval, overtime from hours | payroll (overtime, absence deduction), leave | New page under HR → People | Yes ("Attendance") | `attendance_days`, shifts | branch-aware | High | 4 |
| Employee documents & compliance | Already built (documents, expiry alerts, private files) | — | Profile | No | — | — | — | done |
| Recruitment & onboarding | Useful, not urgent for 100-person companies | employees (import / create) | — | Yes | new tables | — | High | 6 |
| Performance management | Not needed for the brief's workflows | — | — | Yes | new | — | High | 7 |
| Training & development | Not needed now | documents | — | Yes | new | — | Medium | 8 |
