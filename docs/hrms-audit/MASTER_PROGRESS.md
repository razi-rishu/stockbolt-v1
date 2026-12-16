# HRMS — master progress

> Single place to see where the HRMS work stands. Updated at the end of every phase.
> Documents: `01_HR_AUDIT.md` (A–H), `02_ISSUE_REGISTER.md` (J), `03_ROADMAP_AND_ARCHITECTURE.md` (I, K, L, M).

| Phase | Name | Status | Staging tests | Production | Web | Android |
|---|---|---|---|---|---|---|
| phase163 | Employee 360 page, documents, private files | Done | E1–E19 pass | Applied 2026-11-26 | Pushed (f409628) | 1.0.29 (code 30) built |
| H0 | Card opens profile; Edit, Deactivate explicit | Done 2026-11-27, committed a7c1903 | Desktop, tablet, phone: profile has 0 editable fields; Edit → save → profile | No SQL | Pushed | 1.0.31 (code 32) built |
| H1 | HR foundations: fields, employment history, audit, directory, import/export, 100-employee seed | Done 2026-11-27, committed a7c1903 (phase164) | H1–H16 pass; 100 imported via the app's import; screen: filters, search, paging, transfer + raise → timeline; phone | phase164 applied 2026-11-28 | Pushed | 1.0.31 (code 32) built |
| H2 | Leave engine + screens | Done: 792d6af (phase165), 13c5ddc (phase166 + screens) | L1–L26 pass; screens: employee asks, manager approves, HR approves, calendar, settings, Arabic | phase165–166 applied 2026-11-28 | Pushed | 1.0.31 (code 32) built |
| H3 | Payroll upgrade + payslips | Done. HR role without salary built as phase169 (staging; production not yet applied). 744194b (phase167), fddc424 (phase168), 6bdee3d, 478be07, de0b8d5 (screens, payslips, branch report) + leave salary from the leave balance and overdue-raise sync | P0–P16, G1–G12, U1–U8, V1–V8, payslip unit tests; 117 payslips = run net; branch report = 6100 to the cent | phase167 applied 2026-11-28; phase168 applied 2026-11-29 after a dry run matched staging | Pushed (de0b8d5) | 1.0.31 (code 32) built |
| H4 | Self-service | Waiting (D3) | — | — | — | — |
| H5 | Attendance light | Waiting | — | — | — | — |
| H6 | Exit workflow | Built 2026-12-09 (phase183); End of service page in the HR menu 2026-12-16 (no SQL) | local staging | — | — | — |
| H7 | HR dashboard and reports | Waiting | — | — | — | — |

### H1 notes
- **HR roles without salary moved to H3.** Salary sits on the employee row today, so a role that may read the employee but not the salary can only be enforced by the database once salary has its own table (H3). Hiding it on screen alone would not be secure. Until then every HR user needs payroll.read, as now.
- **Test company on staging:** "HR Sim Trading LLC", 101 employees (owner + 100 imported) across Head Office (34), Branch A, B, C (22 each), nine departments, five employment types. Created through onboarding and `import_employees`, never by direct inserts. Local staging only.
- Directory loads 101 employees in about 2.5 s on staging (all rows once, filters instant, 50 per page). Server-side paging is planned only if companies pass ~1,000 employees.

### H2 notes (part 1)
- **Bug found by the tests and fixed before commit:** the approver check compared against a missing delegate (NULL), which made the refusal "unknown" so it did not fire: any signed-in colleague could approve a manager step. Fixed with an explicit COALESCE; test L6 now proves non-approvers and the employee themself are refused.
- **Second fix:** approved leave dated in the future did not reduce the balance until its date. Booked leave now counts at once (L9, L15).
- Only days already earned can be booked; HR can still record leave or adjust a balance with a reason.
- UAE template values are installed inactive and marked "needs verification"; nothing is activated automatically (D1).
- Hourly leave is not supported (half days are).

### H2 notes (part 2)
- **One Leave page for everyone** (`/leave`): My leave (anyone linked to an employee), Approvals (managers, branch approvers, HR), Calendar (HR all; managers their team), All requests and Settings (payroll users). The menu shows Leave with a badge of waiting approvals. Managers need no payroll rights.
- Settings: templates, weekend days, leave year, approval chain, overdue days, branch approvers, leave types, policies (template policies switched on only after an explicit "checked" confirmation), holidays.
- **Bugs found and fixed before commit:** (1) the UAE template carried unused sick and study leave forward without limit (an employee showed 367 sick days); they now lapse yearly. (2) The new document rules called a function ordinary users may not run, which would also have **broken HR uploads on Employee 360** once applied; replaced by a locked-down helper, proven by L24–L26 and the phase163 suite (19/19).
- Not yet: leave salary page still uses its old formula (moves to H3 with payroll); hourly leave; escalation is a flag (HR can act at any step), not automatic reassignment.

### H3 notes
- Decisions P1–P6 accepted 2026-11-28 (document 04).
- UAE companies: gratuity accrual is byte-for-byte the old formula (diff of confirm_payroll_run shows additions only; G4 matches the old figure exactly). **Non-UAE companies stop accruing gratuity on new runs until HR picks a rule** (P5) — before applying phase168 on production, list the non-UAE companies that run payroll so they can be told.
- Loans: the old stored balance column is no longer used; the balance owed is derived. Recoveries stop at the amount owed (proven over three months).
- Leave salary paid for days already approved as annual leave is not deducted from the balance a second time.
- **Production (2026-11-29):** no company outside the UAE had ever run payroll (India: 9 companies, 0 runs), so the P5 change stopped nobody's accrual.
- **Screens built:** Recalculate and a "How" breakdown per run line; Payroll settings (day-rate rule, unpaid base, gratuity rule, salary components); salary history and raises on the profile; Loans and advances (profile card and page); payslips in English and Arabic (print / PDF, one page per employee, DRAFT marked); Payroll by branch (checked against 6100).
- **Saving a draft run** now updates lines in place, so each line keeps its branch, breakdown and component lines.
- **Leave Salary page:** employees covered by an active annual leave policy use their leave balance; everyone else (and every company without leave set up) keeps the 30-days-a-year formula.
- **Raise dated in the future:** payroll uses it from its date. When the date has passed, the profile offers "Update record" so the record (WPS file, leave salary) shows it too.
- **HR role without salary (H3.9) — phase169, design in `05_HR_ROLE_DESIGN.md`:** new grantable permissions hr.read / hr.write and a system role "HR officer". Before this only admins could do any HR work (payroll.* is admin-only). The employees table stays payroll-only; HR reads and writes through functions that never return or accept pay and bank fields. Staging R1–R15 and F1–F4 pass; not yet applied on production.
- Payslips are for payroll users only; employees reading their own come with self-service (H4).

## Decisions (accepted 2026-11-27 as recommended)

| ID | Question | Recommendation |
|---|---|---|
| D1 | Country leave and gratuity rules: ship editable templates marked "verify before use", or leave every company to type its own? | Templates, off until HR confirms each one |
| D2 | Should annual leave liability be provisioned in the books every month (needs a Document 3 rule), or only paid when taken / encashed (today)? | Keep today's method in H2; decide provisioning separately |
| D3 | Self-service needs a login per employee. Do employee logins count toward the plan / user limits? | Free "employee" logins limited to My HR |
| D4 | Split payroll approval from payroll entry (`payroll.approve`)? | Yes |
| D5 | Add a branch to payroll journal lines (needs Document 3 update)? | Yes, in H3 |

## Acceptance test (brief section 21) — current state

| # | Workflow | State |
|---|---|---|
| 1–4 | Create employee, branch directory, card opens profile, update | All pass on staging (H0 + H1) |
| 5–10 | Leave requests, approvals, balances, medical leave, attendance | Leave: pass (H2). Attendance: not built (H5) |
| 11–17 | Payroll with leave, approval, payslip, journals, branch report | Pass on staging: unpaid and partly-paid leave deducted, approval, payslips, journals, branch report reconciled to 6100 |
| 18–19 | Transfer with history kept | Partly: branch transfer recorded with old/new (H1). Past payroll staying intact after a transfer is tested in H3 |
| 20–23 | Resignation, final settlement, access removal, history kept | Built (H6, phase183): exit record + checklist, final salary to the last working day, unused leave, gratuity with loan recovery, login off; production not applied |

**Readiness: not a complete HRMS yet.** Employee records, leave, payroll with leave and loans, payslips and branch cost are built and on production. Self-service (H4), attendance (H5), the exit workflow (H6) and the HR dashboard (H7) are not built.

## HR quality audit (2026-11-30) — `docs/hr-quality-audit/`
| Item | State |
|---|---|
| HR menu (People · Leave · Payroll in one HR section, badge) | Built on staging, uncommitted |
| Fresh 100-employee company (HO 20 / A 30 / B 25 / C 25, 8 departments) | Created on local staging |
| Suites on the fresh company | H1 16/16, L 26/26, P 16/17 (P14 test assumed the 28th; corrected), G 12/12, U 8/8, V 8/8, R 15/15, F 4/4 |
| New probes | X1–X11 (6 pass, 4 real failures), Y1–Y7 (6 pass, Y5 fails), S1–S2 (both fail) |
| Open issues | PR-01, LS-01, LOAN-01, EMP-01, EMP-02 (P1), LS-02, LOAN-02, LOAN-03, PR-02, MB-01 (P2), 13 × P3 |
| SEC-01 | phase170 built + staging matrix 9/9 + production read-only dry run passed (0 employee pay rows on production; 3 payroll-run rows) — **applied + verified on production 2026-12-01** (true/1/false; 304 rows kept, 3 hidden); commit pending |
| phase171 | PR-01, LS-01, LS-02, LOAN-01 warning — built 2026-12-01, staging 14/14 (TB 0); **applied on production 2026-12-01**, fingerprints match staging; uncommitted |
| Next | commit phase171 + web deploy + Android 1.0.32; decisions L1, L2, D4, D3; H6 exit workflow |
| phase223 (2026-12-16) | EOS & clearance tab on the employee: company property (`employee_assets`), sign-offs, leaving documents by country, loans and leave, gratuity working, warnings instead of blocks — built, local staging 43/43; production not applied |
