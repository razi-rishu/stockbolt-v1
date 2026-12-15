/** Employees and leave. */
import type { DataAdapter } from '../adapter';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError, isMissingRelation } from './shared';

export function employeesApi(ctx: AdapterContext): DataAdapter['employees'] {
  const { client, rpcAny, setEmployeePhoto, rest, uploadEmployeeFile } = ctx;
  return {
    async list(company_id, opts) {
      let q = client.from('employees').select('*')
        .eq('company_id', company_id)
        .order('code', { ascending: true });
      if (!opts?.includeInactive) q = q.eq('is_active', true);
      const { data, error } = await q;
      assertNoError(error, 'employees.list');
      return data ?? [];
    },
    async create(row) {
      const { data, error } = await client.from('employees').insert(row).select().single();
      assertNoError(error, 'employees.create');
      return data!;
    },
    async update(id, row) {
      const { error } = await client.from('employees')
        .update({ ...row, updated_at: new Date().toISOString() })
        .eq('id', id);
      assertNoError(error, 'employees.update');
    },
    // phase144 — the server follows the company's code format (Settings → Team).
    async getNextCode(_company_id) {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('next_employee_code', {});
      if (error) throw new SupabaseDataError(`employees.getNextCode: ${error.message}`);
      return String(data ?? '');
    },
    async get(id) {
      const { data, error } = await client.from('employees').select('*').eq('id', id).maybeSingle();
      assertNoError(error, 'employees.get');
      return data ?? null;
    },
    // phase163 — files live in the private 'employee-files' bucket under
    // <company>/<employee>/<random>.<ext>: no user-chosen names in paths.
    async uploadPhoto(company_id, employee_id, file) {
      const path = await uploadEmployeeFile(company_id, employee_id, file, 'photo');
      await setEmployeePhoto(employee_id, path, 'employees.uploadPhoto');
      return path;
    },
    async removePhoto(employee_id, photo_path) {
      await setEmployeePhoto(employee_id, null, 'employees.removePhoto');
      // The record no longer points at it; a leftover file is harmless, so don't fail on it.
      const rm = await client.storage.from('employee-files').remove([photo_path]);
      if (rm.error) console.warn('employees.removePhoto: file not removed', rm.error.message);
    },
    async listDocuments(employee_id) {
      const { data, error } = await client.from('employee_documents').select('*')
        .eq('employee_id', employee_id).order('created_at', { ascending: false });
      assertNoError(error, 'employees.listDocuments');
      return data ?? [];
    },
    async uploadDocument(company_id, employee_id, doc_type, file, leave_request_id) {
      const path = await uploadEmployeeFile(company_id, employee_id, file, leave_request_id ? 'leave' : 'doc');
      // No .select(): an employee attaching to their own leave may add the row but not read the table.
      const { error } = await rest('employee_documents').insert({
        company_id, employee_id, doc_type, file_name: file.name.slice(0, 200) || 'file',
        storage_path: path, mime_type: file.type, file_size: file.size, leave_request_id: leave_request_id ?? null,
      });
      if (error) {
        // Don't leave an unlisted file behind.
        await client.storage.from('employee-files').remove([path]);
        assertNoError(error, 'employees.uploadDocument');
      }
    },
    async removeDocument(doc) {
      const { error } = await client.from('employee_documents').delete().eq('id', doc.id);
      assertNoError(error, 'employees.removeDocument');
      const rm = await client.storage.from('employee-files').remove([doc.storage_path]);
      if (rm.error) console.warn('employees.removeDocument: file not removed', rm.error.message);
    },
    async fileUrl(storage_path) {
      const { data, error } = await client.storage.from('employee-files').createSignedUrl(storage_path, 300);
      if (error || !data?.signedUrl) throw new SupabaseDataError(`employees.fileUrl: ${error?.message ?? 'no url'}`);
      return data.signedUrl;
    },
    async payrollHistory(employee_id) {
      const { data, error } = await client.from('payroll_run_items')
        .select('id, run_id, basic_salary, housing_allowance, transport_allowance, other_allowance, overtime, bonus, deductions, loan_repayment, social_employee, payroll_runs!inner(run_number, period_year, period_month, status, date)')
        .eq('employee_id', employee_id).limit(240);
      assertNoError(error, 'employees.payrollHistory');
      type Raw = { id: string; run_id: string; basic_salary: number; housing_allowance: number; transport_allowance: number;
        other_allowance: number; overtime: number; bonus: number; deductions: number; loan_repayment: number; social_employee?: number;
        payroll_runs: { run_number: string; period_year: number; period_month: number; status: string; date: string } };
      return ((data ?? []) as unknown as Raw[]).map((r) => ({
        id: r.id, run_id: r.run_id, run_number: r.payroll_runs.run_number, period_year: r.payroll_runs.period_year,
        period_month: r.payroll_runs.period_month, run_status: r.payroll_runs.status, date: r.payroll_runs.date,
        basic_salary: Number(r.basic_salary), housing_allowance: Number(r.housing_allowance),
        transport_allowance: Number(r.transport_allowance), other_allowance: Number(r.other_allowance),
        overtime: Number(r.overtime), bonus: Number(r.bonus), deductions: Number(r.deductions), loan_repayment: Number(r.loan_repayment),
        social_employee: Number(r.social_employee ?? 0),
      })).sort((a, b) => (b.period_year - a.period_year) || (b.period_month - a.period_month));
    },
    async history(employee_id) {
      // phase169 — through employee_history(): HR without payroll gets the
      // history with salary events and figures removed. Before phase169 the
      // function does not exist: read the table as before.
      const viaFn = await rpcAny('employee_history', { p_employee: employee_id });
      let data: import('../adapter').EmployeeEventRow[] | null = null;
      if (!viaFn.error) data = (viaFn.data ?? []) as import('../adapter').EmployeeEventRow[];
      else if (!/employee_history|PGRST202|schema cache/i.test(String((viaFn.error as { message?: string; code?: string }).message ?? '') + String((viaFn.error as { code?: string }).code ?? ''))) {
        throw new SupabaseDataError(`employees.history: ${(viaFn.error as { message: string }).message}`);
      } else {
        const { data: rows, error } = await client.from('employee_events').select('*')
          .eq('employee_id', employee_id).order('created_at', { ascending: false }).limit(500);
        // Before phase164 the table does not exist: an empty history, not an error.
        if (error && isMissingRelation(error)) return [];
        assertNoError(error, 'employees.history');
        data = rows as import('../adapter').EmployeeEventRow[];
      }
      // Same-moment rows (an import sets the manager right after joining):
      // the start of the history always comes last.
      const first = (t: string) => (t === 'joined' || t === 'baseline' ? 1 : 0);
      return (data ?? []).slice().sort((a, b) => b.created_at.localeCompare(a.created_at) || first(a.event_type) - first(b.event_type));
    },
    async listHr(includeInactive) {
      const { data, error } = await rpcAny('hr_employees', { p_id: null, p_include_inactive: includeInactive ?? false });
      if (error) throw new SupabaseDataError(`employees.listHr: ${(error as { message: string }).message}`);
      return (data ?? []) as import('../adapter').EmployeeRow[];
    },
    async getHr(id) {
      const { data, error } = await rpcAny('hr_employees', { p_id: id, p_include_inactive: true });
      if (error) throw new SupabaseDataError(`employees.getHr: ${(error as { message: string }).message}`);
      return ((data ?? []) as import('../adapter').EmployeeRow[])[0] ?? null;
    },
    async hrSave(id, fields) {
      const { data, error } = await rpcAny('hr_save_employee', { p_id: id, p_fields: fields });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return data as string;
    },
    async importRows(rows) {
      const { data, error } = await rpcAny('import_employees', { p_rows: rows });
      if (error) throw new SupabaseDataError((error as { message: string }).message);
      return data as import('../adapter').EmployeeImportResult;
    },
  };
}

// phase165/166 — leave engine. Writes go through the database functions.
export function leaveApi(ctx: AdapterContext): DataAdapter['leave'] {
  const { rpcAny, rest } = ctx;
  const call = async <T,>(fn: string, args: Record<string, unknown>, ctx: string): Promise<T> => {
    const { data, error } = await rpcAny(fn, args);
    if (error) throw new SupabaseDataError((error as { message: string }).message || ctx);
    return data as T;
  };
  const rows = async <T,>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>, ctx: string): Promise<T[]> => {
    const { data, error } = await q;
    if (error) throw new SupabaseDataError(`${ctx}: ${error.message}`);
    return (data ?? []) as T[];
  };
  const ok = async (q: PromiseLike<{ error: { message: string } | null }>, ctx: string) => {
    const { error } = await q;
    if (error) throw new SupabaseDataError(`${ctx}: ${error.message}`);
  };
  const api: import('../adapter').LeaveAPI = {
    context: () => call('my_hr_context', {}, 'leave.context'),
    myLeave: () => call('my_leave', {}, 'leave.myLeave'),
    balance: (e, t, d) => call('leave_balance', { p_employee: e, p_type: t, ...(d ? { p_as_of: d } : {}) }, 'leave.balance'),
    countDays: async (e, t, f, to, h) => Number(await call('leave_count_days', { p_employee: e, p_type: t, p_from: f, p_to: to, p_half: h }, 'leave.countDays')),
    submit: (i) => call('submit_leave', { p_employee: i.employee_id, p_type: i.leave_type_id, p_from: i.date_from, p_to: i.date_to, p_half: i.half_day, p_reason: i.reason ?? null }, 'leave.submit'),
    act: (id, action, note, to) => call('act_on_leave', { p_request: id, p_action: action, p_note: note ?? null, p_to_employee: to ?? null }, 'leave.act'),
    resubmit: async (id, f, to, h, r) => { await call('resubmit_leave', { p_request: id, p_from: f, p_to: to, p_half: h, p_reason: r ?? null }, 'leave.resubmit'); },
    cancel: async (id, note) => { await call('cancel_leave', { p_request: id, p_note: note ?? null }, 'leave.cancel'); },
    record: (i) => call('record_leave', { p_employee: i.employee_id, p_type: i.leave_type_id, p_from: i.date_from, p_to: i.date_to, p_half: i.half_day, p_reason: i.reason ?? null }, 'leave.record'),
    adjust: async (e, t, kind, days, date, note) => { await call('adjust_leave_balance', { p_employee: e, p_type: t, p_kind: kind, p_days: days, p_date: date, p_note: note }, 'leave.adjust'); },
    inbox: () => call('leave_inbox', {}, 'leave.inbox'),
    calendar: (f, to, b) => call('leave_calendar', { p_from: f, p_to: to, p_branch: b ?? null }, 'leave.calendar'),
    listRequests: (f, to) => rows(rest('leave_requests').select('id, employee_id, leave_type_id, date_from, date_to, half_day, days, reason, status, current_step, chain, created_at, decided_at')
      .lte('date_from', to).gte('date_to', f).order('created_at', { ascending: false }).limit(1000), 'leave.listRequests'),
    listForEmployee: (id) => rows(rest('leave_requests').select('id, employee_id, leave_type_id, date_from, date_to, half_day, days, reason, status, current_step, chain, created_at, decided_at')
      .eq('employee_id', id).order('date_from', { ascending: false }).limit(200), 'leave.listForEmployee'),
    steps: (id) => rows(rest('leave_request_steps').select('*').eq('request_id', id).order('created_at'), 'leave.steps'),
    listTypes: () => rows(rest('leave_types').select('*').order('sort_order').order('name'), 'leave.listTypes'),
    saveType: async (r) => { await ok(r.id ? rest('leave_types').update({ ...r, updated_at: new Date().toISOString() }).eq('id', r.id) : rest('leave_types').insert(r), 'leave.saveType'); },
    listPolicies: () => rows(rest('leave_policies').select('*').order('created_at'), 'leave.listPolicies'),
    savePolicy: async (r) => { await ok(r.id ? rest('leave_policies').update({ ...r, updated_at: new Date().toISOString() }).eq('id', r.id) : rest('leave_policies').insert(r), 'leave.savePolicy'); },
    deletePolicy: async (id) => { await ok(rest('leave_policies').delete().eq('id', id), 'leave.deletePolicy'); },
    listHolidays: (y) => rows(rest('holidays').select('*').gte('date', `${y}-01-01`).lte('date', `${y}-12-31`).order('date'), 'leave.listHolidays'),
    addHoliday: async (r) => { await ok(rest('holidays').insert(r), 'leave.addHoliday'); },
    deleteHoliday: async (id) => { await ok(rest('holidays').delete().eq('id', id), 'leave.deleteHoliday'); },
    getSettings: async () => (await rows<import('../adapter').HrSettings>(rest('hr_settings').select('*').limit(1), 'leave.getSettings'))[0] ?? null,
    saveSettings: async (r) => { await ok(rest('hr_settings').upsert({ ...r, updated_at: new Date().toISOString() }, { onConflict: 'company_id' }), 'leave.saveSettings'); },
    installTemplate: (pack) => call('install_leave_template', { p_pack: pack }, 'leave.installTemplate'),
    setEmergencyLeave: (days) => call('set_emergency_leave', { p_days: days }, 'leave.setEmergencyLeave'),
    setBranchManager: async (b, e) => { await ok(rest('branches').update({ manager_employee_id: e }).eq('id', b), 'leave.setBranchManager'); },
  };
  return api;
}
