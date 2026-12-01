# 14 — Implementation log

| Date | Change | Files | Status |
|---|---|---|---|
| 2026-11-30 | **HR menu**: Payroll section and the separate Leave entry merged into one HR section (People · Leave · Payroll), same pages and addresses, per-link permissions, badge on the HR row and on Leave | `components/app-layout.tsx`, `i18n/en.json`, `i18n/ar.json`, `styles/stockbolt-ocean-teal.css` | Built, staging-checked (desktop, phone, Arabic), uncommitted |
| 2026-11-30 | Arabic group heading "People" made distinct from "Employees" (شؤون الموظفين) | `i18n/ar.json` | uncommitted |
| 2026-11-30 | Code-comment order fixed in the directory helpers (no behaviour change) | `payroll/employee-directory.ts` | uncommitted |
| 2026-11-30 | Test company **HR QA Trading LLC** (HO 20 / A 30 / B 25 / C 25, 8 departments) and new probes X1–X11, Y1–Y7, S1–S2 | scratchpad only (local staging) | done |
| 2026-11-30 | **phase170 (SEC-01)**: audit rows carrying pay or bank data readable only with payroll.read | `supabase/migrations/20261130000001_phase170_audit_log_pay_privacy.sql` | Staging applied twice, matrix M1–M9 pass; production dry run passed; **applied on production 2026-12-01 and verified (true/1/false; 304 rows kept, 3 hidden, 301 visible)**; committed f6797ad (not pushed) |
| 2026-12-01 | **phase171**: PR-01 (unique month rule ignores void runs), LS-01 (leave salary refused beyond the available annual balance), LS-02 (`void_leave_salary` + Void button), LOAN-01 (settlement refused while a loan is owed unless confirmed; warning in the settlement screen; amount owed kept in the audit row). Also: a refused leave-salary payment no longer leaves a draft row behind | `supabase/migrations/20261201000001_phase171_payroll_exit_fixes.sql`, `data/adapter.ts`, `data/supabaseAdapter.ts`, `data/selfHostedAdapter.ts`, `payroll/leave-salary.tsx`, `payroll/employee-360/final-settlement-modal.tsx`, `i18n/en.json`, `i18n/ar.json` | Staging applied twice; probes P1–P2, L1–L7, O1–O4, Z1 pass (14/14, TB 0); **applied on production 2026-12-01** by the owner — check row 0/1/ledger_writer/6/ledger_writer/false/false/true/false; read-only fingerprints match staging (settle_gratuity 79c65112, tg_leave_salary_ledger e941006b, void_leave_salary 86c3ce7d), 1 settle_gratuity version, 0 duplicate live months; uncommitted |

## Planned (waiting for approval)
Commit phase171 + app changes; web deploy and Android 1.0.32 (code 33). LOAN-01 recovery (decision L1).
