# 02 — Employee management audit

> 2026-11-30, local staging. Evidence: suites H1 (16/16), R1–R15 (15/15, HR officer), phase163 profile checks, edge probes X3/X5/X6/X7 (`10_REAL_WORLD_SCENARIO_RESULTS.md`), screen checks as admin and HR officer (desktop, phone, Arabic).

## A. Directory
| Check | Result | Note |
|---|---|---|
| Listing, 100+ employees | Pass | 50 per page; ~0.9 s to first rows with ~130 employees |
| Cards on phone | Pass | table turns into cards (`cardTitleKey="name"`) |
| Photo | Partly verified | upload path coded and guarded (`employee_file_ok`); **not run end to end — local staging has no Storage** |
| ID, name, designation, department, branch, status | Pass | |
| Contact details | Searchable, **not shown** in the list | EMP-04 (P3) |
| Search | Pass | name, Arabic name, code, phone, email, designation, department; ~0.1 s |
| Filters | Pass | branch, department, employment type, status, documents expiring |
| Sorting | **Missing** | EMP-03 (P3) |
| Count | Pass | "N active", "showing X of Y" when filtered |
| Bulk operations | **Missing** | EMP-05 (P3) — e.g. bulk transfer, bulk deactivate |
| Export / import | Pass | Excel export; CSV/Excel import all-or-nothing with row errors; HR officers' export omits pay; their import drops salary columns (R10) |

## B. Card opens the profile (known bug)
**Fixed earlier (H0, a7c1903) and re-verified:** a card or row opens the read-only profile; **Edit** opens the form (`?edit=1`); **Cancel** asks before discarding and returns to the profile with nothing saved; **Save** validates (name required) and returns to the profile; **Deactivate** and **Delete** ask for confirmation; Delete and final settlement are admin-only, deactivate needs `hr.write`. Checked on desktop and phone.

## C. Profile
| Section | Present | Permission |
|---|---|---|
| Personal, contact, emergency contact, address | Yes | `hr.read` |
| Photo, ID card, "Connected to" | Yes | `hr.read` (package hidden from HR officers) |
| Branch, department, designation, manager, joining date, status, probation, contract | Yes | `hr.read` |
| Salary structure, bank/IBAN (masked), salary history, loans, payroll history, payslips | Yes | **payroll only** — enforced in the database (R2–R4, R6) |
| Documents with expiry and files | Yes | `hr.read`; files private per company |
| Leave history | Payout history only on the profile; leave requests and balances are on the Leave page | EMP-06 (P3): no leave balance card on the profile |
| Attendance history | Not built (H5) | — |
| Salary revision history | Yes (salary history card + timeline) | payroll only |
| Transfer history | Yes (timeline: branch, department, designation, manager, type, status) | salary events hidden from HR officers |

## D. Lifecycle simulation
| Step | Result | Evidence |
|---|---|---|
| 1–2 Register and join | Pass | H1, R5 (history starts with "joined") |
| 3–4 Probation, confirmation | Fields + history events; **no reminder or confirm action** | EMP-07 (P3) |
| 5 Salary revision | Pass (from a date, history kept, confirmed months protected) | P1, P13, V2–V3 |
| 6 Promotion | Pass as a designation change event | H2 |
| 7–8 Department / branch transfer | Pass, history kept, payroll keeps the old branch on past lines | H2, P8, X3 |
| 9 Resignation | **Gap**: no resignation record, notice period or last working day; deactivation date = click date | EMP-01 (P1) |
| 10 Termination | **Gap**: no termination reason or record | EMP-01 |
| 11 Final settlement | Partial: pays gratuity only; ignores outstanding loans, unpaid salary days and leave encashment | EMP-02 (P1), LOAN-01 |
| 12 Deactivation | Pass; history, payroll lines and documents kept | X7 |

Historical information was never lost in any step tested.

## Findings
EMP-01, EMP-02 (P1); EMP-03 … EMP-08 (P3) — full detail in `11_ISSUE_REGISTER.md`.
