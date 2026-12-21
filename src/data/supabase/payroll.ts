/** Payroll. */
import type { DataAdapter, GratuityDue, GratuityParams } from '../adapter';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError } from './shared';

/** phase179/183 — numbers of a gratuity due as they arrive from the database. */
function normGratuityDue(d: Record<string, unknown>): GratuityDue {
  const n = (v: unknown) => Number(v ?? 0);
  return { ...(d as unknown as GratuityDue), service_days: n(d.service_days), unpaid_days: n(d.unpaid_days), years: n(d.years),
    counted_years: n(d.counted_years), basic: n(d.basic), amount: n(d.amount), accrued: n(d.accrued), settled: n(d.settled),
    min_years: d.min_years == null ? null : n(d.min_years), cap: d.cap == null ? null : n(d.cap),
    wage: n(d.wage), share: d.share == null ? 1 : n(d.share), provision: n(d.provision) };
}

export function payrollApi(ctx: AdapterContext): DataAdapter['payroll'] {
  const { client, rpcAny } = ctx;
  return {
    async listRuns(company_id) {
      const { data, error } = await client.from('payroll_runs').select('*')
        .eq('company_id', company_id)
        .order('period_year', { ascending: false })
        .order('period_month', { ascending: false });
      assertNoError(error, 'payroll.listRuns');
      return data ?? [];
    },
    async getRun(id) {
      const { data, error } = await client.from('payroll_runs').select('*').eq('id', id).single();
      if (error?.code === 'PGRST116') return null;
      assertNoError(error, 'payroll.getRun');
      return data;
    },
    async getItems(run_id) {
      const { data, error } = await client.from('payroll_run_items').select('*')
        .eq('run_id', run_id).order('created_at');
      assertNoError(error, 'payroll.getItems');
      return (data ?? []) as import('../adapter').PayrollRunItemRow[];
    },
    async createRun(run, items) {
      const { data, error } = await client.from('payroll_runs').insert(run).select().single();
      assertNoError(error, 'payroll.createRun');
      if (items.length > 0) {
        const withRun = items.map(i => ({ ...i, run_id: data!.id }));
        const { error: e2 } = await client.from('payroll_run_items').insert(withRun as never);   // phase184 hours columns are not in the generated types
        assertNoError(e2, 'payroll.createRun.items');
      }
      return data!;
    },
    async updateRun(id, items, notes) {
      // Guard client-side; the RPCs guard server-side too.
      const { data: run } = await client.from('payroll_runs').select('status, company_id').eq('id', id).single();
      if (run?.status !== 'draft') throw new SupabaseDataError('Only draft payroll runs can be edited');
      // phase167 — update lines in place (one row per employee per run) so the
      // branch, the builder's breakdown and the component lines stay with them.
      // Only removed employees' lines are deleted.
      const keep = items.map(i => i.employee_id);
      let del = client.from('payroll_run_items').delete().eq('run_id', id);
      if (keep.length > 0) del = del.not('employee_id', 'in', `(${keep.join(',')})`);
      const { error: eDel } = await del;
      assertNoError(eDel, 'payroll.updateRun.clear');
      if (items.length > 0) {
        const withRun = items.map(({ id: _drop, ...i }) => ({ ...i, run_id: id }));
        const { error: eIns } = await client.from('payroll_run_items')
          .upsert(withRun as never, { onConflict: 'run_id,employee_id', defaultToNull: false });
        assertNoError(eIns, 'payroll.updateRun.items');
      }
      const { error: eUpd } = await client.from('payroll_runs')
        .update({ notes: notes ?? null, updated_at: new Date().toISOString() })
        .eq('id', id);
      assertNoError(eUpd, 'payroll.updateRun');
    },
    async removeRun(id) {
      const { data: run } = await client.from('payroll_runs').select('status').eq('id', id).single();
      if (run?.status !== 'draft') throw new SupabaseDataError('Only draft payroll runs can be deleted');
      const { error } = await client.from('payroll_runs').delete().eq('id', id);
      assertNoError(error, 'payroll.removeRun');
    },
    async confirmRun(run_id) {
      const { data, error } = await client.rpc('confirm_payroll_run' as never, { p_run_id: run_id } as never);
      assertNoError(error, 'payroll.confirmRun');
      return data as unknown as import('../adapter').PayrollConfirmResult;
    },
    async payRun(run_id, bank_account_id, date) {
      const { data, error } = await client.rpc('pay_payroll_run' as never, {
        p_run_id: run_id, p_bank_account_id: bank_account_id, p_date: date ?? null,
      } as never);
      assertNoError(error, 'payroll.payRun');
      return data as unknown as import('../adapter').PayrollPayResult;
    },
    async voidRun(run_id, reason) {
      const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('void_payroll_run', { p_run_id: run_id, p_reason: reason });
      if (error) throw new SupabaseDataError(`payroll.voidRun: ${error.message}`);
    },
    async getNextRunNumber(company_id) {
      const { data, error } = await client.rpc('get_next_document_number', {
        p_company_id: company_id, p_prefix: 'PAY',
      });
      assertNoError(error, 'payroll.getNextRunNumber');
      return data as string;
    },
    async buildRun(run_id) {
      const { data, error } = await rpcAny('build_payroll_run', { p_run_id: run_id });
      if (error) throw new SupabaseDataError(`payroll.buildRun: ${(error as { message: string }).message}`);
      return data as import('../adapter').PayrollBuildResult;
    },
    async lineComponents(run_id) {
      const { data: its, error: e1 } = await client.from('payroll_run_items').select('id').eq('run_id', run_id);
      assertNoError(e1, 'payroll.lineComponents.items');
      const ids = (its ?? []).map(r => r.id);
      if (ids.length === 0) return [];
      const out: import('../adapter').PayrollLineComponent[] = [];
      for (let i = 0; i < ids.length; i += 150) {   // keep the URL short
        const { data, error } = await client.from('payroll_line_components')
          .select('id, run_item_id, component_id, code, name, kind, amount').in('run_item_id', ids.slice(i, i + 150));
        if (error) throw new SupabaseDataError(`payroll.lineComponents: ${error.message}`);
        out.push(...((data ?? []) as unknown as import('../adapter').PayrollLineComponent[]));
      }
      return out;
    },
    async listComponents() {
      const { data, error } = await client.from('salary_components')
        .select('*').order('sort_order').order('name');
      if (error) throw new SupabaseDataError(`payroll.listComponents: ${error.message}`);
      return (data ?? []) as unknown as import('../adapter').SalaryComponent[];
    },
    async saveComponent(row) {
      const q = client.from('salary_components');
      const { error } = row.id
        ? await q.update({ ...row, updated_at: new Date().toISOString() } as never).eq('id', row.id)
        : await q.insert(row as never);
      if (error) throw new SupabaseDataError(`payroll.saveComponent: ${error.message}`);
    },
    async salaryHistory(employee_id) {
      const { data, error } = await client.from('employee_salary')
        .select('*').eq('employee_id' as never, employee_id as never).order('effective_from', { ascending: false });
      if (error) throw new SupabaseDataError(`payroll.salaryHistory: ${error.message}`);
      return (data ?? []) as unknown as import('../adapter').EmployeeSalaryRow[];
    },
    async setSalary(a) {
      const { data, error } = await rpcAny('set_employee_salary', {
        p_employee: a.employee_id, p_from: a.from, p_basic: a.basic, p_housing: a.housing, p_transport: a.transport,
        p_other: a.other, p_components: a.components, p_note: a.note ?? null,
      });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return data as string;
    },
    async listLoans(employee_id) {
      let q = client.from('employee_loans')
        .select('id, company_id, employee_id, date, amount, monthly_installment, status, kind, bank_account_id, journal_entry_id, notes, created_at')
        .order('date', { ascending: false });
      if (employee_id) q = q.eq('employee_id' as never, employee_id as never);
      const { data, error } = await q;
      if (error) throw new SupabaseDataError(`payroll.listLoans: ${error.message}`);
      return (data ?? []) as unknown as import('../adapter').EmployeeLoanRow[];
    },
    async loanBalance(employee_id) {
      const { data, error } = await rpcAny('employee_loan_balance', { p_employee: employee_id });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return Number(data ?? 0);
    },
    async giveLoan(a) {
      const { data, error } = await rpcAny('give_employee_loan', {
        p_employee: a.employee_id, p_amount: a.amount, p_installment: a.installment, p_date: a.date,
        p_bank_account_id: a.bank_account_id, p_kind: a.kind, p_note: a.note ?? null,
      });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return data as { loan_id: string; je_id: string; entry_number: string };
    },
    async voidLoan(loan_id, reason) {
      const { error } = await rpcAny('void_employee_loan', { p_loan: loan_id, p_reason: reason });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
    },
    // ── phase182: social insurance ──
    async listSocialSchemes() {
      const { data, error } = await client.from('social_schemes')
        .select('*').order('sort_order').order('code');
      if (error) throw new SupabaseDataError(`payroll.listSocialSchemes: ${error.message}`);
      return (data ?? []) as unknown as import('../adapter').SocialScheme[];
    },
    async saveSocialScheme(row) {
      const { id, ...rest } = row;
      const tbl = client.from('social_schemes');
      const { error } = id
        ? await tbl.update({ ...rest, updated_at: new Date().toISOString() } as never).eq('id', id)
        : await tbl.insert(rest as never);
      if (error) throw new SupabaseDataError(`payroll.saveSocialScheme: ${error.message}`);
    },
    async installSocialSchemes() {
      const { data, error } = await rpcAny('install_social_schemes', {});
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return data as { added: number; country: string };
    },
    async socialContributions(run_id) {
      const { data, error } = await client.from('payroll_social_contributions')
        .select('id, run_id, run_item_id, employee_id, scheme_code, scheme_name, wage, employee_pct, employer_pct, employee_amount, employer_amount')
        .eq('run_id' as never, run_id as never);
      if (error) throw new SupabaseDataError(`payroll.socialContributions: ${error.message}`);
      return (data ?? []) as unknown as import('../adapter').SocialContribution[];
    },
    async socialOwed() {
      const { data, error } = await rpcAny('social_insurance_owed', {});
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return ((data ?? []) as import('../adapter').SocialOwed[]).map((r) => ({ ...r,
        employee_share: Number(r.employee_share), employer_share: Number(r.employer_share), paid: Number(r.paid), owed: Number(r.owed) }));
    },
    async listSocialPayments() {
      const { data, error } = await client.from('social_insurance_payments')
        .select('id, number, scheme_code, date, amount, bank_account_id, reference, status, journal_entry_id, void_reason, created_at')
        .order('date', { ascending: false }).order('number', { ascending: false });
      if (error) throw new SupabaseDataError(`payroll.listSocialPayments: ${error.message}`);
      return (data ?? []) as unknown as import('../adapter').SocialPayment[];
    },
    async paySocialInsurance(a) {
      const { data, error } = await rpcAny('pay_social_insurance', {
        p_scheme: a.scheme_code, p_amount: a.amount, p_bank_account_id: a.bank_account_id, p_date: a.date, p_reference: a.reference ?? null,
      });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return data as { id: string; number: string; je_id: string; entry_number: string };
    },
    async getExit(employee_id) {
      // A narrow query shape: only what the exit card reads.
      type Q = { eq(c: string, v: string): Q; neq(c: string, v: string): Q; order(c: string, o: { ascending: boolean }): Q;
                 limit(n: number): PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> };
      const { data, error } = await (client.from as unknown as (t: string) => { select(c: string): Q })('employee_exits')
        .select('id, employee_id, exit_type, notice_date, last_working_day, status, checklist, notes, cancel_reason, settlement, settled_at, created_at')
        .eq('employee_id', employee_id).neq('status', 'cancelled').order('created_at', { ascending: false }).limit(1);
      if (error) throw new SupabaseDataError(`payroll.getExit: ${error.message}`);
      return ((data ?? [])[0] ?? null) as unknown as import('../adapter').EmployeeExit | null;
    },
    async listExits() {
      const { data, error } = await client.from('employee_exits')
        .select('id, employee_id, exit_type, notice_date, last_working_day, status, checklist, notes, cancel_reason, settlement, settled_at, created_at')
        .neq('status', 'cancelled').order('created_at', { ascending: false }).limit(1000);
      if (error) throw new SupabaseDataError(`payroll.listExits: ${error.message}`);
      return (data ?? []) as unknown as import('../adapter').EmployeeExit[];
    },
    async startExit(employee_id, f) {
      const { data, error } = await rpcAny('start_exit', { p_employee: employee_id, p_type: f.exit_type, p_notice_date: f.notice_date,
        p_last_day: f.last_working_day, p_notes: f.notes ?? null });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return data as string;
    },
    async updateExit(exit_id, f) {
      const { error } = await rpcAny('update_exit', { p_exit: exit_id, p_type: f.exit_type, p_notice_date: f.notice_date,
        p_last_day: f.last_working_day, p_notes: f.notes ?? null });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
    },
    // phase223 — sign-offs, leaving documents, warnings, company property.
    async exitWorkspace(exit_id) {
      const { data, error } = await rpcAny('exit_workspace', { p_exit: exit_id });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      const d = data as unknown as import('../adapter').ExitWorkspace;
      return { ...d, leave_days: Number(d.leave_days ?? 0), unpaid_days: Number(d.unpaid_days ?? 0) };
    },
    async setExitItem(exit_id, key, state, note) {
      const { error } = await rpcAny('set_exit_item', { p_exit: exit_id, p_key: key, p_state: state, p_note: note });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
    },
    async listEmployeeAssets(employee_id) {
      const { data, error } = await client.from('employee_assets')
        .select('id, employee_id, fixed_asset_id, kind, name, serial_no, issued_on, note, status, closed_on, close_note, charge_amount, from_asset_id')
        .eq('employee_id', employee_id).order('issued_on', { ascending: false }).limit(500);
      if (error) throw new SupabaseDataError(`payroll.listEmployeeAssets: ${error.message}`);
      return (data ?? []).map((a) => ({ ...a, charge_amount: Number(a.charge_amount) })) as import('../adapter').EmployeeAssetRow[];
    },
    async saveEmployeeAsset(a) {
      const { error } = await rpcAny('save_employee_asset', { p_id: a.id, p_employee: a.employee_id, p_kind: a.kind, p_name: a.name,
        p_serial: a.serial_no, p_issued_on: a.issued_on, p_note: a.note, p_fixed_asset: a.fixed_asset_id });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
    },
    async setEmployeeAssetStatus(a) {
      const { error } = await rpcAny('set_employee_asset_status', { p_id: a.id, p_status: a.status, p_date: a.date ?? null, p_note: a.note ?? null,
        p_charge: a.charge ?? 0, p_to_employee: a.to_employee_id ?? null });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
    },
    async deleteEmployeeAsset(id) {
      const { error } = await rpcAny('delete_employee_asset', { p_id: id });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
    },
    async cancelExit(exit_id, reason) {
      const { error } = await rpcAny('cancel_exit', { p_exit: exit_id, p_reason: reason });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
    },
    async exitSheet(exit_id) {
      const { data, error } = await rpcAny('exit_settlement_sheet', { p_exit: exit_id });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      const d = data as Record<string, unknown>;
      const n = (v: unknown) => Number(v ?? 0);
      const run = d.final_run as Record<string, unknown> | null;
      return { ...(d as unknown as import('../adapter').ExitSheet),
        final_run: run ? { ...(run as unknown as import('../adapter').ExitFinalRun),
          net: run.net == null ? null : n(run.net), loan_repayment: run.loan_repayment == null ? null : n(run.loan_repayment) } : null,
        leave_days: n(d.leave_days), daily_rate: n(d.daily_rate), leave_amount: n(d.leave_amount),
        gratuity: d.gratuity ? normGratuityDue(d.gratuity as Record<string, unknown>) : null,
        loan_owed: n(d.loan_owed), loan_from_gratuity: n(d.loan_from_gratuity) };
    },
    async settleExit(a) {
      const { data, error } = await rpcAny('settle_exit', { p_exit: a.exit_id, p_bank_account_id: a.bank_account_id, p_date: a.date,
        p_leave_days: a.leave_days, p_leave_amount: a.leave_amount, p_gratuity: a.gratuity, p_reason: a.reason ?? null,
        p_release: a.release ?? false, p_loan_deduct: a.loan_deduct, p_accept: true });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return data as import('../adapter').ExitSettlement;
    },
    async voidSocialPayment(id, reason) {
      const { error } = await rpcAny('void_social_insurance_payment', { p_id: id, p_reason: reason });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
    },
    async setLoanInstallment(loan_id, installment) {
      const { error } = await client.from('employee_loans')
        .update({ monthly_installment: installment, updated_at: new Date().toISOString() } as never).eq('id', loan_id);
      if (error) throw new SupabaseDataError(`payroll.setLoanInstallment: ${error.message}`);
    },
    async settleGratuity(employee_id, amount, bank_account_id, opts) {
      const { data, error } = await client.rpc('settle_gratuity' as never, {
        p_employee_id: employee_id, p_amount: amount, p_bank_account_id: bank_account_id,
        p_date: opts?.date ?? null, p_deactivate: opts?.deactivate ?? true,
        p_loan_ack: opts?.loan_ack ?? false, p_reason: opts?.reason ?? null,
        p_leaving_reason: opts?.leaving_reason ?? null, p_release: opts?.release ?? false,
      } as never);
      assertNoError(error, 'payroll.settleGratuity');
      return data as unknown as { je_id: string; entry_number: string };
    },
    async gratuityDue(employee_id, as_of, leaving_reason) {
      const { data, error } = await rpcAny('gratuity_entitlement', { p_employee: employee_id, p_as_of: as_of, p_leaving_reason: leaving_reason ?? null });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return normGratuityDue(data as Record<string, unknown>);
    },
    async overtimeRates(run_id) {
      const { data, error } = await rpcAny('payroll_overtime_rates', { p_run: run_id });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        employee_id: String(r.employee_id), hourly: Number(r.hourly ?? 0), rate_normal: Number(r.rate_normal ?? 0),
        rate_rest: Number(r.rate_rest ?? 0), rate_holiday: Number(r.rate_holiday ?? 0),
      }));
    },
    async overtimeDefaults() {
      const { data, error } = await rpcAny('overtime_settings', {});
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      const d = (data as { defaults?: Record<string, unknown> } | null)?.defaults;
      return d ? ({
        wage_basis: d.wage_basis, days_per_month: Number(d.days_per_month), hours_per_day: Number(d.hours_per_day),
        rate_normal: Number(d.rate_normal), rate_rest: Number(d.rate_rest), rate_holiday: Number(d.rate_holiday),
      } as import('../adapter').OvertimeParams) : null;
    },
    async gratuityRuleDefaults(rule) {
      const { data, error } = await rpcAny('gratuity_rule_defaults', { p_rule: rule ?? null });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return (data ?? null) as GratuityParams | null;
    },
    async gratuityEstimates(as_of) {
      const { data, error } = await rpcAny('gratuity_estimates', as_of ? { p_as_of: as_of } : {});
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        employee_id: String(r.employee_id), amount: Number(r.amount ?? 0), eligible: !!r.eligible, years: Number(r.years ?? 0) }));
    },
    async dailyRate(employee_id, on) {
      const { data, error } = await rpcAny('payroll_daily_rate', { p_employee: employee_id, p_on: on });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return Number(data ?? 0);
    },
    async listLeaveSalary(company_id) {
      const { data, error } = await client.from('leave_salary_payments').select('*')
        .eq('company_id', company_id).order('date', { ascending: false });
      assertNoError(error, 'payroll.listLeaveSalary');
      return data ?? [];
    },
    async createLeaveSalary(row) {
      const { data, error } = await client.from('leave_salary_payments').insert(row).select().single();
      assertNoError(error, 'payroll.createLeaveSalary');
      return data!;
    },
    async payLeaveSalary(id) {
      const { data, error } = await client.rpc('pay_leave_salary' as never, { p_id: id } as never);
      assertNoError(error, 'payroll.payLeaveSalary');
      return data as unknown as { je_id: string; entry_number: string };
    },
    async voidLeaveSalary(id, reason) {
      const { error } = await rpcAny('void_leave_salary', { p_id: id, p_reason: reason });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
    },
    async removeLeaveSalary(id) {
      const { data: row } = await client.from('leave_salary_payments').select('status').eq('id', id).single();
      if (row?.status === 'paid') throw new SupabaseDataError('Paid leave salary cannot be deleted');
      const { error } = await client.from('leave_salary_payments').delete().eq('id', id);
      assertNoError(error, 'payroll.removeLeaveSalary');
    },
  };
}
