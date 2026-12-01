# 09 — Performance and usability audit

> 2026-11-30, local staging (Docker on the developer PC, Vite dev server — production builds are faster). Company with ≈130 employees.

| Check | Measured | Target / note |
|---|---|---|
| Employee directory, first rows | 0.89 s | fine; loads all rows once, then filters in the browser; server paging planned only past ~1,000 employees |
| Search (type → filtered list) | 0.10 s | instant |
| Employee profile (with salary history) | 0.78 s (0.90 s) | fine |
| Leave calendar (month) | 0.52 s | fine |
| Build a 100-employee payroll run | a few seconds (suite runs build and confirm 107-line runs repeatedly) | acceptable; one database call |
| Payroll by branch (7 runs) | < 2 s | one call per run (≤ 12 a year) |
| 117 payslips on one page | renders in about 1 s | print is one page per employee |
| Concurrent users | not load-tested (single PC); concurrent edit behaviour → EMP-08 | — |
| Document upload | **not tested end to end: local staging has no Storage service** | to check on production with a test file |
| Mobile navigation | HR menu, directory cards, profile, payslips, loans checked at 375 px, English and Arabic | pass |

## Usability notes
- Loading states on every HR page; errors shown in plain words from the database.
- Buttons disable while saving (no double submission); the database also refuses duplicate payment, duplicate runs and double approval.
- No column sorting in the directory (EMP-03); contact details are searchable but not shown (EMP-04).
- The HR section does not open by itself when you land on an HR page from a link (same as other sections) — P3, not logged separately.
