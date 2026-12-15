/** The company, its settings, branches, team and approvals. */
import type { Database, Json } from '@/types/database';
import type {
  BranchInsert, BranchRow, BranchUpdate, Company, CompanyConfigurationRow, CompanyUpdate,
  DataAdapter, ProfileBranchRow, SetupDraftRow,
} from '../adapter';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError, isMissingRelation } from './shared';

// ── Companies ──────────────────────────────────────────────────────────
export function companiesApi(ctx: AdapterContext): DataAdapter['companies'] {
  const { client } = ctx;
  return {
    async list(): Promise<Company[]> {
      const { data, error } = await client.from('companies').select('*');
      assertNoError(error, 'companies.list');
      return data ?? [];
    },
    async getById(id): Promise<Company | null> {
      const { data, error } = await client.from('companies').select('*').eq('id', id).maybeSingle();
      assertNoError(error, 'companies.getById');
      return data;
    },
    async update(id, data: CompanyUpdate) {
      const { error } = await client.from('companies').update(data as Database['public']['Tables']['companies']['Update']).eq('id', id);
      assertNoError(error, 'companies.update');
    },
    async uploadLogo(company_id, file) {
      const ext = file.name.split('.').pop() ?? 'png';
      const path = `${company_id}/logo.${ext}`;
      const { error } = await client.storage.from('logos').upload(path, file, { upsert: true, contentType: file.type });
      if (error) throw new SupabaseDataError(`uploadLogo: ${error.message}`);
      const { data } = client.storage.from('logos').getPublicUrl(path);
      return data.publicUrl;
    },
    async getPrintConfig(company_id) {
      const { data, error } = await client.from('companies').select('print_config').eq('id', company_id).single();
      assertNoError(error, 'companies.getPrintConfig');
      return (data?.print_config ?? {}) as unknown as import('../adapter').PrintConfig;
    },
    async savePrintConfig(company_id, config) {
      const { error } = await client.from('companies').update({ print_config: config as unknown as NonNullable<Json> }).eq('id', company_id);
      assertNoError(error, 'companies.savePrintConfig');
    },
  };
}

export function companyConfigurationApi(ctx: AdapterContext): DataAdapter['companyConfiguration'] {
  const { client, rpcAny } = ctx;
  return {
    // Global v1 (global01). Results are
    // cast to the hand-written row type.
    async get(company_id): Promise<CompanyConfigurationRow | null> {
      const { data, error } = await client.from('company_configurations').select('*')
        .eq('company_id', company_id).maybeSingle();
      // A database without global01 has no configurations: every company
      // is then a legacy company (legacyConfiguration), exactly as today.
      if (error && isMissingRelation(error)) return null;
      assertNoError(error, 'companyConfiguration.get');
      return (data ?? null) as CompanyConfigurationRow | null;
    },
    async save(input): Promise<void> {
      const { error } = await rpcAny('save_company_configuration', {
        p_taxonomy_version: input.taxonomy_version,
        p_activity_keys: input.activity_keys,
        p_primary_activity_key: input.primary_activity_key,
        p_enabled_modules: input.enabled_modules,
      });
      assertNoError(error as Error | null, 'companyConfiguration.save');
    },
    async hasTransactions(company_id): Promise<boolean> {
      // Same test as global02's guard: any journal entry or stock movement.
      const [je, sl] = await Promise.all([
        client.from('journal_entries').select('id', { count: 'exact', head: true }).eq('company_id', company_id).limit(1),
        client.from('stock_ledger').select('id', { count: 'exact', head: true }).eq('company_id', company_id).limit(1),
      ]);
      assertNoError(je.error, 'companyConfiguration.hasTransactions');
      assertNoError(sl.error, 'companyConfiguration.hasTransactions');
      return (je.count ?? 0) > 0 || (sl.count ?? 0) > 0;
    },
  };
}

// Global v1 Phase 6 (global03).
export function branchesApi(ctx: AdapterContext): DataAdapter['branches'] {
  const { client } = ctx;
  return {
    async list(company_id): Promise<BranchRow[]> {
      const { data, error } = await client.from('branches').select('*')
        .eq('company_id', company_id).order('is_default', { ascending: false }).order('name');
      if (error && isMissingRelation(error)) return [];
      assertNoError(error, 'branches.list');
      return (data ?? []) as BranchRow[];
    },
    async create(row: BranchInsert): Promise<BranchRow> {
      const { data, error } = await client.from('branches').insert(row).select().single();
      assertNoError(error, 'branches.create');
      return data as BranchRow;
    },
    async update(id, row: BranchUpdate): Promise<void> {
      const { error } = await client.from('branches').update(row).eq('id', id);
      assertNoError(error, 'branches.update');
    },
    async assignWarehouse(warehouse_id, branch_id): Promise<void> {
      const { error } = await client.from('warehouses').update({ branch_id }).eq('id', warehouse_id);
      assertNoError(error, 'branches.assignWarehouse');
    },
    async listAssignments(company_id): Promise<ProfileBranchRow[]> {
      const { data, error } = await client.from('profile_branches').select('company_id, profile_id, branch_id')
        .eq('company_id', company_id);
      if (error && isMissingRelation(error)) return [];
      assertNoError(error, 'branches.listAssignments');
      return (data ?? []) as ProfileBranchRow[];
    },
    async setAssignments(company_id, profile_id, branch_ids): Promise<void> {
      const { error: dErr } = await client.from('profile_branches').delete()
        .eq('company_id', company_id).eq('profile_id', profile_id);
      assertNoError(dErr, 'branches.setAssignments delete');
      if (branch_ids.length === 0) return;
      const { error } = await client.from('profile_branches')
        .insert(branch_ids.map((branch_id) => ({ company_id, profile_id, branch_id })));
      assertNoError(error, 'branches.setAssignments insert');
    },
    async isRestricted(): Promise<boolean> {
      const { data, error } = await client.rpc('_branch_restricted');
      // Before global06 is applied the function does not exist: nobody is restricted.
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') return false;
        assertNoError(error, 'branches.isRestricted');
      }
      return data === true;
    },
    async setAccess(profile_id, access): Promise<void> {
      const { error } = await client.from('profiles').update({ branch_access: access }).eq('id', profile_id);
      assertNoError(error, 'branches.setAccess');
    },
    async setEnforcement(company_id, enabled): Promise<void> {
      const { error } = await client.from('companies').update({ branch_restriction_enabled: enabled }).eq('id', company_id);
      assertNoError(error, 'branches.setEnforcement');
    },
  };
}

// Global v1 Phase 7 (global04): one draft per signed-in user and kind.
export function setupDraftsApi(ctx: AdapterContext): DataAdapter['setupDrafts'] {
  const { client } = ctx;
  return {
    async get(kind): Promise<SetupDraftRow | null> {
      const { data, error } = await client.from('setup_drafts').select('*').eq('kind', kind).maybeSingle();
      if (error && isMissingRelation(error)) return null;
      assertNoError(error, 'setupDrafts.get');
      return (data ?? null) as SetupDraftRow | null;
    },
    async save(kind, step, payload, company_id = null): Promise<void> {
      const { data: auth } = await client.auth.getUser();
      if (!auth.user) throw new SupabaseDataError('setupDrafts.save: not signed in');
      const { error } = await client.from('setup_drafts')
        .upsert({ user_id: auth.user.id, kind, step, payload: payload as NonNullable<Json>, company_id }, { onConflict: 'user_id,kind' });
      if (error && isMissingRelation(error)) return;
      assertNoError(error, 'setupDrafts.save');
    },
    async remove(kind): Promise<void> {
      const { error } = await client.from('setup_drafts').delete().eq('kind', kind);
      if (error && isMissingRelation(error)) return;
      assertNoError(error, 'setupDrafts.remove');
    },
  };
}

export function inventorySettingsApi(ctx: AdapterContext): DataAdapter['inventorySettings'] {
  const { client } = ctx;
  return {
    // phase153 — a database without it has no settings: every feature on, as today.
    async get(company_id) {
      const { data, error } = await client.from('inventory_settings').select('*')
        .eq('company_id', company_id).maybeSingle();
      if (error && isMissingRelation(error)) return null;
      assertNoError(error, 'inventorySettings.get');
      return data ?? null;
    },
    async save(company_id, settings): Promise<void> {
      const { error } = await client.from('inventory_settings')
        .upsert({ company_id, ...settings } as Database['public']['Tables']['inventory_settings']['Insert'], { onConflict: 'company_id' });
      assertNoError(error, 'inventorySettings.save');
    },
  };
}

// ── Document numbering settings (2026-06-13) ─────────────────────────
export function documentSequencesApi(ctx: AdapterContext): DataAdapter['documentSequences'] {
  const { client } = ctx;
  return {
    async list(company_id) {
      const { data, error } = await client.from('document_sequences').select('*')
        .eq('company_id', company_id).order('prefix');
      assertNoError(error, 'documentSequences.list');
      return data ?? [];
    },
    async save(company_id, prefix, patch) {
      const { error } = await client.from('document_sequences').upsert({
        company_id, prefix,
        format: patch.format,
        pad_zeros: patch.pad_zeros,
        reset_yearly: patch.reset_yearly,
        current_value: patch.current_value,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'company_id,prefix' });
      assertNoError(error, 'documentSequences.save');
    },
  };
}

// phase129 — staff identity. Server functions only: they scope to the
// caller's company, check the role permission, and never expose salary.
export function staffApi(ctx: AdapterContext): DataAdapter['staff'] {
  const { client } = ctx;
  return {
    async search(query) {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('search_staff', { p_query: query });
      if (error) throw new SupabaseDataError(`staff.search: ${error.message}`);
      return (data ?? []) as import('../adapter').StaffSearchRow[];
    },
    async list(role, includeInactive = false) {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('list_staff', { p_role: role, p_include_inactive: includeInactive });
      if (error) throw new SupabaseDataError(`staff.list: ${error.message}`);
      return (data ?? []) as import('../adapter').StaffListRow[];
    },
    async create(input) {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('create_staff', {
        p_name: input.name, p_name_ar: input.name_ar ?? null, p_phone: input.phone ?? null,
        p_email: input.email ?? null, p_role: input.role, p_commission_pct: input.commission_pct ?? 0,
      });
      if (error) throw new SupabaseDataError(`staff.create: ${error.message}`);
      return data as import('../adapter').StaffCreateResult;
    },
    async assignRole(employee_id, role, on, commission_pct) {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('assign_staff_role', {
        p_employee_id: employee_id, p_role: role, p_on: on, p_commission_pct: commission_pct ?? null,
      });
      if (error) throw new SupabaseDataError(`staff.assignRole: ${error.message}`);
      return { salesperson_id: ((data as { salesperson_id?: string | null } | null)?.salesperson_id) ?? null };
    },
    async updateBasic(employee_id, input) {
      const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('update_staff_basic', {
        p_employee_id: employee_id, p_name: input.name, p_name_ar: input.name_ar ?? null,
        p_phone: input.phone ?? null, p_email: input.email ?? null, p_commission_pct: input.commission_pct ?? null,
      });
      if (error) throw new SupabaseDataError(`staff.updateBasic: ${error.message}`);
    },
    async deleteEmployee(employee_id) {
      const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('delete_employee', { p_employee_id: employee_id });
      if (error) throw new SupabaseDataError(`staff.deleteEmployee: ${error.message}`);
    },
  };
}

export function teamApi(ctx: AdapterContext): DataAdapter['team'] {
  const { client } = ctx;
  // bind: a detached client.rpc loses `this` ("reading 'rest'").
  const rpc = (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>).bind(client);
  const call = async (fn: string, args: Record<string, unknown>, label: string) => {
    const { data, error } = await rpc(fn, args);
    if (error) throw new SupabaseDataError(`team.${label}: ${error.message}`);
    return data;
  };
  return {
    async list(includeInactive = false) {
      return ((await call('list_team', { p_include_inactive: includeInactive }, 'list')) ?? []) as import('../adapter').TeamMember[];
    },
    async nextCode() {
      return String((await call('next_employee_code', {}, 'nextCode')) ?? '');
    },
    async setManager(employee_id, manager_id) {
      await call('set_employee_manager', { p_employee_id: employee_id, p_manager_id: manager_id }, 'setManager');
    },
    async setTop(employee_id) {
      await call('set_team_top', { p_employee_id: employee_id }, 'setTop');
    },
    async updatePosition(employee_id, designation, department) {
      await call('update_employee_position', { p_employee_id: employee_id, p_designation: designation, p_department: department }, 'updatePosition');
    },
    async linkUser(employee_id, user_id) {
      await call('link_employee_user', { p_employee_id: employee_id, p_user_id: user_id }, 'linkUser');
    },
  };
}

export function approvalsApi(ctx: AdapterContext): DataAdapter['approvals'] {
  const { client } = ctx;
  // bind: a detached client.rpc loses `this`.
  const rpc = (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>).bind(client);
  const call = async (fn: string, args: Record<string, unknown>, label: string) => {
    const { data, error } = await rpc(fn, args);
    if (error) throw new SupabaseDataError(`approvals.${label}: ${error.message}`);
    return data;
  };
  type A = import('../adapter').ApprovalsAPI;
  const api: A = {
    async config() { return (await call('approval_config', {}, 'config')) as import('../adapter').ApprovalConfig; },
    async saveRule(doc_type, enabled, min_amount) { await call('save_approval_rule', { p_doc_type: doc_type, p_enabled: enabled, p_min_amount: min_amount }, 'saveRule'); },
    async setAuthority(employee_id, doc_type, max_amount) { await call('set_approval_authority', { p_employee_id: employee_id, p_doc_type: doc_type, p_max_amount: max_amount }, 'setAuthority'); },
    async removeAuthority(id) { await call('remove_approval_authority', { p_id: id }, 'removeAuthority'); },
    async listApprovers(doc_type) { return ((await call('list_approvers', { p_doc_type: doc_type }, 'listApprovers')) ?? []) as import('../adapter').ApproverRow[]; },
    async submit(doc_type, doc_id, assignee, note, confirm_args) {
      return String(await call('submit_for_approval', { p_doc_type: doc_type, p_doc_id: doc_id, p_assignee: assignee, p_note: note ?? null, p_confirm_args: confirm_args ?? {} }, 'submit'));
    },
    async approve(request_id, next_employee_id, note) {
      return (await call('approve_request', { p_request_id: request_id, p_next: next_employee_id ?? null, p_note: note ?? null }, 'approve')) as { status: 'approved' | 'pending'; next_employee_id?: string };
    },
    async reject(request_id, reason) { await call('reject_request', { p_request_id: request_id, p_reason: reason }, 'reject'); },
    async forward(request_id, to, note) { await call('forward_request', { p_request_id: request_id, p_to: to, p_note: note ?? null }, 'forward'); },
    async cancel(request_id) { await call('cancel_approval_request', { p_request_id: request_id }, 'cancel'); },
    async docState(doc_type, doc_id) { return (await call('doc_approval_state', { p_doc_type: doc_type, p_doc_id: doc_id }, 'docState')) as import('../adapter').DocApprovalState; },
    async docSteps(doc_id) { return ((await call('doc_approval_steps', { p_doc_id: doc_id }, 'docSteps')) ?? []) as import('../adapter').ApprovalStepRow[]; },
    async list(scope, all = false) { return ((await call('list_approval_requests', { p_scope: scope, p_all: all }, 'list')) ?? []) as import('../adapter').ApprovalRequestRow[]; },
    async pendingJournal(doc_id) { return ((await call('pending_journal', { p_doc_id: doc_id }, 'pendingJournal')) ?? null) as import('../adapter').PendingJournal | null; },
  };
  return api;
}
