# 17 — SEC-01 incident report and phase170 plan

> 2026-11-30. Investigation on production was **read-only** (SELECT queries and the log viewer). **Update 2026-12-01: phase170 applied on production with the owner's approval and verified (§6). Not committed yet.**

## 1. Root cause
`audit_logs` has one read rule, `audit_logs_select USING (company_id = current_user_company_id())` — any signed-in user of the company can read every audit row. Three writers put pay data into those rows:

| Writer | Since | Data |
|---|---|---|
| `tg_employees_history` (phase164) on employee update | 2026-11-28 (applied on production) | basic, housing, transport, other allowance, bank name, IBAN, routing code, MOL id, pay method — old and new |
| `settle_gratuity` | payroll part 3 | amount paid to one employee |
| `confirm_payroll_run`, `pay_payroll_run`, `void_payroll_run` | payroll part 2 | run gross, net, gratuity |

Every way to read audit rows goes through that rule: the app's Audit log report (`getAuditLog`), document activity panels (`getEntityAuditLog`, document activity), the company backup export, and the REST API. No view, realtime publication or SECURITY DEFINER function returns audit rows (the only definer touching the table, `reset_company_data`, deletes). So the fix belongs in the read rule, nowhere else.

## 2. Production exposure (measured 2026-11-30)
| Measure | Production |
|---|---|
| Audit rows in total | 304 |
| Rows with an employee's pay or bank data (phase164) | **0** — no salary, allowance or bank change has been made since phase164 went live, so nothing was written |
| Rows with an IBAN or bank name value | **0** |
| Gratuity settlement rows | **0** |
| Payroll run rows (confirm / pay, company totals) | **3**, in **2** companies, 13–28 Nov 2026 |
| Employees affected | **0** |
| Non-admin users in those 2 companies | **1** (role *sales*, created 2026-11-20; permissions sales.read/write, inventory.read, reports.read) |
| Could that user open the Audit log screen? | **No** — the screens need `accounting.read` or settings rights; only a direct API call would reach the rows |
| API requests to `audit_logs` in the retained logs | **0** in the last 24 hours (search verified to work on another table) |
| Older request logs | **Not available**: the Free plan keeps API logs for 1 day; there is no evidence either way for 20–29 Nov |

**Conclusion (evidence-based):** no employee's salary or bank details exist in the production audit log, so none could have been exposed. Company payroll totals for two companies were readable by one sales user through the API only; there is no retained evidence of access, and no evidence that it did not happen before the log window. The phase164 leak is **latent**: the first salary or bank change by an admin would expose it.
Payroll totals of a company also appear, by design, in the P&L (salaries expense) for users with report access.

### Incident response notes (not legal advice)
- Under UAE PDPL and India's DPDP Act, notification duties attach to a breach of **personal data**. On the evidence above no individual's salary or bank data was exposed on production. Company payroll totals are business-confidential; whether to inform the two companies is the owner's decision.
- Evidence preserved: this report; production counts above (re-runnable query in §6). No audit rows were or will be deleted.
- Recommendation: apply phase170 before anyone edits an employee's pay or bank details on production.

## 3. Fix — phase170 (`supabase/migrations/20261130000001_phase170_audit_log_pay_privacy.sql`, sha256 c6a7102f)
- New `_audit_row_payroll_sensitive(entity_type, action, old_data, new_data)` (pure function): true for `payroll_run` rows, employee `gratuity_settlement` rows, and employee rows whose old or new data contains any pay or bank key.
- `audit_logs_select` becomes: same company **and** (row not payroll-sensitive **or** `payroll.read`). Checks run once per query (`(SELECT …)`).
- `lock_timeout 5s` so the change never queues behind posting traffic.
- Nothing deleted or edited; inserts, triggers and posting functions untouched; no app change needed.
- Masking was considered: hiding is used instead because HR officers already get a salary-free history from `employee_history()` (phase169), and a masked copy of an audit row would still show that a pay change happened.

### Before / after
| User | Before | After |
|---|---|---|
| Anonymous | 0 rows | refused |
| Salesperson, viewer, warehouse / counter, accountant | **all rows incl. pay and bank** | ordinary rows only |
| HR officer (`hr.*`) | **all rows incl. pay and bank** | ordinary rows only (history via `employee_history`) |
| User with a per-user "payroll.read" allow (non-admin) | all rows | ordinary rows only (payroll is admin-only) |
| Administrator | all rows | all rows |
| Another company | none | none |

## 4. Staging security matrix (HR QA Trading LLC, 156 audit rows: 20 payroll-sensitive incl. 5 with test IBANs old and new, 136 ordinary)
| # | User | Expected | Result |
|---|---|---|---|
| M1 | Anonymous | denied | **Pass** (refused) |
| M2 | Salesperson | sensitive denied, ordinary visible | **Pass** — 136 rows, 0 sensitive, 0 IBAN; app report 0, employee activity 0 |
| M3 | HR officer | same | **Pass** — same figures |
| M4 | Viewer (reports / warehouse-type) | same | **Pass** — same figures |
| M5 | HR officer with explicit per-user payroll.read allow | denied (payroll admin-only) | **Pass** — 0 sensitive |
| M6 | Administrator | everything | **Pass** — 156/156, 20 sensitive, 5 IBAN; app report shows 13, employee activity 5 |
| M7 | User of another company | nothing | **Pass** — 0 |
| M8 | Ordinary rows unchanged | 136 = 136 | **Pass** |
| M9 | Writes unaffected | audit row still written | **Pass** |
| S1/S2 | Earlier leak probe (sales, HR officer) | 0 pay rows | **Pass** (was failing) |
| — | Re-run of phase170 | no change | **Pass** |
| — | Static security checks | 312 | **Pass** |

"HR director with explicit authorisation" and "payroll-authorised user" both mean **admin** today: there is no grantable payroll permission (phase131). A grantable `payroll.read` for non-admins is decision D4.

## 5. Production dry run (read-only, 2026-11-30)
| Assumption | Production |
|---|---|
| Policies on `audit_logs` | 2: `audit_logs_insert` (a), `audit_logs_select` (r), both permissive — same as staging |
| Current read rule | exactly `(company_id = current_user_company_id())` |
| RLS enabled | yes |
| Column types | entity_type text, action text, old_data jsonb, new_data jsonb, company_id uuid |
| Non-object payloads | 0 |
| Helper already present | no |
| `has_perm(text)`, `current_user_company_id()` | present |
| Rows visible to non-payroll users after the change | 301 of 304 (the 3 payroll run rows hidden) |
| Long transactions / foreign locks on audit_logs | 0 / none (only the dry-run query's own) |
| Locking risk | `DROP/CREATE POLICY` takes a brief exclusive lock; `lock_timeout 5s` makes it fail rather than wait if busy — re-run then |

## 6. Production verification (after applying)
1. The migration's own check: `policy_has_payroll_gate = true, helper = 1, anon_helper = false`.
2. Re-run the read-only exposure query (`scratchpad/prod-sec01-inv.sql`): `current_select_rule` shows the payroll gate; counts unchanged (nothing deleted).
3. Sign in to the app as the admin: Reports → Audit log still lists everything.
Not done on production on purpose: impersonating a user inside the SQL editor (`SET ROLE authenticated`) — known to crash this Postgres build when a refused function is hit (memory: supautils hint_roles); the staging matrix covers it.

### Applied on production — 2026-12-01
Applied through the SQL editor (file length 4109, sha256 c6a7102f checked in the editor before running). The only prompt was the editor's "destructive operations" warning for `DROP POLICY`, which is recreated in the same transaction.

| Check | Expected | Production |
|---|---|---|
| Migration check: policy_has_payroll_gate / helper / anon_helper | true / 1 / false | **true / 1 / false** |
| Read rule | company + payroll gate | `company_id = (SELECT current_user_company_id()) AND (NOT _audit_row_payroll_sensitive(…) OR (SELECT has_perm('payroll.read')))` |
| Policies on audit_logs / RLS on | 2 / yes | **2 / yes** |
| Audit rows (nothing deleted) | 304 | **304** |
| Hidden from non-payroll users | 3 (payroll runs) | **3** |
| Still visible to every company user | 301 | **301** |
| Helper callable by signed-in users / anonymous | yes / no | **yes / no** |

Not checked by me: step 3 (admin opens Reports → Audit log in the app). It needs a real admin sign-in, so it is left for the owner.

## 7. Rollback
`DROP POLICY audit_logs_select …; CREATE POLICY audit_logs_select … USING (company_id = public.current_user_company_id()); DROP FUNCTION public._audit_row_payroll_sensitive(text, text, jsonb, jsonb);` — restores the old rule exactly (and re-opens SEC-01; use only if the new rule breaks a screen).

## 8. Unresolved risks
- Access before 29 Nov cannot be ruled in or out (log retention 1 day).
- Anonymous requests to `audit_logs` now get "permission denied" instead of an empty list (no app path does this).
- Any signed-in user can still **insert** audit rows for their own company (forged entries) — separate issue SEC-02 (P2), not part of this fix.
- Payroll totals stay visible in the P&L to report users by design.

## 9. Other stage-1 fixes — status
Not built yet (were proposed, not implemented): PR-01, LS-01, LS-02, LOAN-01 (warning only, no new accounting rule). They will be a separate migration (phase171) after SEC-01, so the security fix ships alone.

## 10. Recommended deployment sequence and approvals needed
1. **Approve applying phase170 on production** (SQL editor, file sha c6a7102f) → run §6 checks.
2. **Approve a commit** of phase170 + this report on its own (no app code involved; no push or Android build needed for SEC-01).
3. Then, separately: build phase171 (PR-01, LS-01, LS-02, LOAN-01 warning) on staging and review; commit the HR menu with the audit docs.
