/** Health check, backup, operator screens, support and search. */
import { rankMatches, searchPatterns } from '@/lib/search-patterns';
import type { DataAdapter, InvariantResult } from '../adapter';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError } from './shared';

// ── Header search helpers (2026-12-03) ─────────────────────────────────────
interface GlobalDocSpec {
  table: string;
  /** Kinds this table can produce; payments decide per row. */
  kinds: import('../adapter').GlobalSearchKind[];
  number: string;
  /** Free-text columns matched with the plain pattern. */
  text: string[];
  party: 'contact_id' | 'supplier_id';
  amount: 'total_amount' | 'amount' | null;
  currency: boolean;
}

const GLOBAL_DOC_SPECS: GlobalDocSpec[] = [
  { table: 'invoices',        kinds: ['invoice'],        number: 'invoice_number',     text: ['reference'], party: 'contact_id',  amount: 'total_amount', currency: true },
  { table: 'sales_quotes',    kinds: ['quote'],          number: 'quote_number',       text: ['reference'], party: 'contact_id',  amount: 'total_amount', currency: true },
  { table: 'sales_orders',    kinds: ['sales_order'],    number: 'order_number',       text: ['reference'], party: 'contact_id',  amount: 'total_amount', currency: true },
  { table: 'delivery_notes',  kinds: ['delivery_note'],  number: 'delivery_number',    text: ['received_by'], party: 'contact_id', amount: null,          currency: false },
  { table: 'credit_notes',    kinds: ['credit_note'],    number: 'credit_note_number', text: [],            party: 'contact_id',  amount: 'total_amount', currency: true },
  { table: 'payments',        kinds: ['customer_payment', 'vendor_payment'], number: 'payment_number', text: ['reference'], party: 'contact_id', amount: 'amount', currency: true },
  { table: 'vendor_bills',    kinds: ['vendor_bill'],    number: 'bill_number',        text: ['supplier_bill_number', 'reference'], party: 'supplier_id', amount: 'total_amount', currency: true },
  { table: 'purchase_orders', kinds: ['purchase_order'], number: 'po_number',          text: ['reference'], party: 'supplier_id', amount: 'total_amount', currency: true },
  { table: 'goods_receipts',  kinds: ['goods_receipt'],  number: 'grn_number',         text: [],            party: 'supplier_id', amount: null,           currency: false },
  { table: 'expenses',        kinds: ['expense'],        number: 'expense_number',     text: ['reference'], party: 'supplier_id', amount: 'total_amount', currency: false },
  { table: 'debit_notes',     kinds: ['debit_note'],     number: 'debit_note_number',  text: [],            party: 'supplier_id', amount: 'total_amount', currency: true },
];

// ── Phase 10: System Health ───────────────────────────────────────────────
export function systemHealthApi(ctx: AdapterContext): DataAdapter['systemHealth'] {
  const { client } = ctx;
  return {
    async check(company_id, as_of_date): Promise<InvariantResult[]> {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('verify_invariants', {
          p_company_id: company_id,
          p_as_of_date: as_of_date ?? new Date().toISOString().slice(0, 10),
        });
      assertNoError(error as Error | null, 'systemHealth.check');
      return (data as InvariantResult[]) ?? [];
    },
    async findMalformedJEs(company_id, as_of_date): Promise<import('../adapter').MalformedJE[]> {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('find_malformed_jes', {
          p_company_id: company_id,
          p_as_of_date: as_of_date ?? new Date().toISOString().slice(0, 10),
        });
      assertNoError(error as Error | null, 'systemHealth.findMalformedJEs');
      return (data as import('../adapter').MalformedJE[]) ?? [];
    },
    async repairVendorBillJE(je_id): Promise<import('../adapter').RepairResult> {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('repair_vendor_bill_je', { p_je_id: je_id });
      assertNoError(error as Error | null, 'systemHealth.repairVendorBillJE');
      return data as import('../adapter').RepairResult;
    },
    async findArMismatches(company_id, as_of_date): Promise<import('../adapter').ArMismatch[]> {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('find_ar_mismatches', {
          p_company_id: company_id,
          p_as_of_date: as_of_date ?? new Date().toISOString().slice(0, 10),
        });
      assertNoError(error as Error | null, 'systemHealth.findArMismatches');
      return (data as import('../adapter').ArMismatch[]) ?? [];
    },
    async findStockMismatches(company_id, as_of_date): Promise<import('../adapter').StockMismatch[]> {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('find_stock_mismatches', {
          p_company_id: company_id,
          p_as_of_date: as_of_date ?? new Date().toISOString().slice(0, 10),
        });
      assertNoError(error as Error | null, 'systemHealth.findStockMismatches');
      return (data as import('../adapter').StockMismatch[]) ?? [];
    },

    // ── AC-V2c — deferred-COGS repairs ────────────────────────────────────
    // Both RPCs resolve the tenant from auth.uid(), so they only work inside
    // a signed-in session — which is exactly why they need a UI rather than
    // a SQL-editor command. Neither takes a company_id: passing one would
    // reopen the cross-tenant hole phase65 just closed.
    async repairCogsSubledger(dry_run): Promise<import('../adapter').SubledgerRepairResult> {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('repair_flushed_cogs_subledger', { p_dry_run: dry_run });
      assertNoError(error as Error | null, 'systemHealth.repairCogsSubledger');
      return data as import('../adapter').SubledgerRepairResult;
    },
    async repairStrandedDeferredCogs(dry_run): Promise<import('../adapter').DeferredCogsRepairResult> {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('flush_stranded_deferred_cogs', { p_dry_run: dry_run });
      assertNoError(error as Error | null, 'systemHealth.repairStrandedDeferredCogs');
      return data as import('../adapter').DeferredCogsRepairResult;
    },
  };
}

// ── Phase 4: Bank Accounts ────────────────────────────────────────────
export function backupApi(ctx: AdapterContext): DataAdapter['backup'] {
  const { client } = ctx;
  return {
    async exportAll(company_id, onProgress): Promise<import('../adapter').BackupResult> {
      const { BACKUP_TABLES, BACKUP_UNSCOPED, BACKUP_VIA_FUNCTION } = await import('@/lib/backup-manifest');
      // Tables closed to direct reads: one call per function, cached here.
      const viaFn: Record<string, { data: Record<string, unknown[]> | null; error: string | null }> = {};
      const readViaFunction = async (fn: string) => {
        if (!viaFn[fn]) {
          const { data, error } = await (
            client.rpc as unknown as (f: string) => Promise<{ data: unknown; error: { message: string } | null }>
          )(fn);
          viaFn[fn] = { data: (data ?? null) as Record<string, unknown[]> | null, error: error?.message ?? null };
        }
        return viaFn[fn]!;
      };

      // PostgREST caps a response at 1000 rows. A plain select therefore
      // SUCCEEDS and returns a short answer, which is the exact failure a
      // backup must never have: complete-looking and missing data. So every
      // table is paged explicitly, and hitting the ceiling is reported
      // rather than silently accepted.
      const PAGE = 1000;
      const MAX_PAGES = 200;            // 200k rows per table

      // The typed client restricts `from()` to a literal union of table names.
      // The backup walks a manifest of table names, so it needs the string
      // form. Narrow, `any`-free, and justified per AGENTS.md 9.1.
      type Pageable = {
        eq: (col: string, val: string) => Pageable;
        range: (from: number, to: number) => Promise<{
          data: unknown; error: { message: string } | null;
        }>;
      };
      const fromAnyTable = (t: string) =>
        (client.from as unknown as (name: string) => { select: (cols: string) => Pageable })(t);

      const out: import('../adapter').BackupTable[] = [];
      for (let i = 0; i < BACKUP_TABLES.length; i++) {
        const table = BACKUP_TABLES[i]!;
        onProgress?.(table, i, BACKUP_TABLES.length);

        const rows: Record<string, unknown>[] = [];
        let truncated = false;
        let failure: string | undefined;

        const fn = BACKUP_VIA_FUNCTION[table];
        if (fn) {
          const r = await readViaFunction(fn);
          if (r.error) failure = r.error;
          else rows.push(...((r.data?.[table] ?? []) as Record<string, unknown>[]));
          out.push({ table, rows, truncated, ...(failure ? { error: failure } : {}) });
          continue;
        }

        for (let page = 0; page < MAX_PAGES; page++) {
          let q = fromAnyTable(table).select('*');
          // Defence in depth. RLS already scopes every one of these; the
          // explicit filter means a future policy mistake degrades to an
          // empty backup rather than someone else's books.
          if (!BACKUP_UNSCOPED.has(table)) {
            q = q.eq('company_id', company_id);
          }
          const { data, error } = await q.range(page * PAGE, (page + 1) * PAGE - 1);

          if (error) { failure = error.message; break; }
          const batch = (data ?? []) as Record<string, unknown>[];
          rows.push(...batch);
          if (batch.length < PAGE) break;
          if (page === MAX_PAGES - 1) truncated = true;
        }

        out.push({ table, rows, truncated, ...(failure ? { error: failure } : {}) });
      }

      // The company's own name, for the filename and the manifest header.
      const { data: co } = await client
        .from('companies').select('name').eq('id', company_id).maybeSingle();

      return {
        company_id,
        company_name: (co as { name?: string } | null)?.name ?? 'company',
        generated_at: new Date().toISOString(),
        tables: out,
        total_rows: out.reduce((n, t) => n + t.rows.length, 0),
        truncated_tables: out.filter(t => t.truncated).map(t => t.table),
        failed_tables: out.filter(t => t.error).map(t => t.table),
      };
    },
  };
}

// ── Phase 12.13: Admin / destructive operations ───────────────────────
export function adminApi(ctx: AdapterContext): DataAdapter['admin'] {
  const { client, rpcAny } = ctx;
  return {
    async resetCompanyData(company_id, confirmation): Promise<import('../adapter').ResetCompanyDataResult> {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>)
        ('reset_company_data', {
          company_id:   company_id,
          confirmation: confirmation,
        });
      assertNoError(error as Error | null, 'admin.resetCompanyData');
      return data as import('../adapter').ResetCompanyDataResult;
    },
    // Phase 20 — platform-owner (cross-tenant) metrics.
    async isPlatformAdmin(): Promise<boolean> {
      const { data, error } = await (client.rpc as unknown as (fn: string) => Promise<{ data: unknown; error: unknown }>)('is_platform_admin');
      if (error) return false;   // fail closed
      return data === true;
    },
    async getDashboard(): Promise<import('../adapter').AdminDashboard> {
      const { data, error } = await (client.rpc as unknown as (fn: string) => Promise<{ data: unknown; error: unknown }>)('get_admin_dashboard');
      assertNoError(error as Error | null, 'admin.getDashboard');
      return data as import('../adapter').AdminDashboard;
    },
    // phase141 — owner-only insights.
    async overview(days) {
      const { data, error } = await rpcAny('admin_overview', { p_days: days });
      assertNoError(error as Error | null, 'admin.overview');
      return data as import('../adapter').AdminOverview;
    },
    async listUsers(p) {
      const { data, error } = await rpcAny('admin_list_users', {
        p_search: p.search || null, p_filter: p.filter ?? 'all', p_limit: p.limit ?? 50, p_offset: p.offset ?? 0 });
      assertNoError(error as Error | null, 'admin.listUsers');
      return data as import('../adapter').AdminPage<import('../adapter').AdminUserRow>;
    },
    async listCompanies(p) {
      const { data, error } = await rpcAny('admin_list_companies', {
        p_search: p.search || null, p_filter: p.filter ?? 'all', p_country: p.country ?? null,
        p_limit: p.limit ?? 50, p_offset: p.offset ?? 0 });
      assertNoError(error as Error | null, 'admin.listCompanies');
      return data as import('../adapter').AdminPage<import('../adapter').AdminCompanyRow>;
    },
    async companyDetail(id) {
      const { data, error } = await rpcAny('admin_company_detail', { p_company: id });
      assertNoError(error as Error | null, 'admin.companyDetail');
      return (data ?? null) as import('../adapter').AdminCompanyDetail | null;
    },
    async recentSignups(since) {
      const { data, error } = await rpcAny('admin_recent_signups', { p_since: since });
      if (error) return [];   // not an owner, or not applied yet: no alerts
      return (data ?? []) as import('../adapter').AdminSignup[];
    },
    // phase142 — Control Center.
    async overviewRange(from, to) {
      const { data, error } = await rpcAny('admin_overview_range', { p_from: from, p_to: to });
      assertNoError(error as Error | null, 'admin.overviewRange');
      return data as import('../adapter').AdminOverviewRange;
    },
    async businesses(q) {
      const { data, error } = await rpcAny('admin_businesses', {
        p_search: q.search || null, p_filter: q.filter ?? 'all', p_country: q.country ?? null,
        p_activities: q.activities && q.activities.length ? q.activities : null,
        p_from: q.from || null, p_to: q.to || null, p_sort: q.sort ?? 'created_at', p_dir: q.dir ?? 'desc',
        p_limit: q.limit ?? 50, p_offset: q.offset ?? 0 });
      assertNoError(error as Error | null, 'admin.businesses');
      return data as import('../adapter').AdminBusinessesPage;
    },
    async businessDetail(id) {
      const { data, error } = await rpcAny('admin_business_detail', { p_company: id });
      assertNoError(error as Error | null, 'admin.businessDetail');
      return (data ?? null) as import('../adapter').AdminBusinessDetail | null;
    },
    async companyAccess(id) {
      const { data, error } = await rpcAny('platform_company_access', { p_company: id });
      // Before phase151 is applied the panel simply hides.
      if (error) return null;
      return (data ?? null) as import('../adapter').CompanyAccess | null;
    },
    async extendFreePeriod(id, until, reason) {
      const { data, error } = await rpcAny('platform_extend_free_period', { p_company: id, p_until: until, p_reason: reason ?? null });
      assertNoError(error as Error | null, 'admin.extendFreePeriod');
      return data as import('../adapter').CompanyAccess;
    },
    async setBillingExempt(id, exempt, reason) {
      const { data, error } = await rpcAny('platform_set_billing_exempt', { p_company: id, p_exempt: exempt, p_reason: reason ?? null });
      assertNoError(error as Error | null, 'admin.setBillingExempt');
      return data as import('../adapter').CompanyAccess;
    },
  };
}

// phase133 — Help & Support. Reads go through RLS (own tickets, or every
// ticket for an operator); every write is a server function that takes
// the user and company from the session. Files live in a PRIVATE bucket.
export function supportApi(ctx: AdapterContext): DataAdapter['support'] {
  const { client } = ctx;
  return {
    async createTicket(input) {
      const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_create_ticket', {
        p_category: input.category, p_subject: input.subject, p_description: input.description,
        p_module: input.module ?? null, p_contact_preference: input.contact_preference ?? 'in_app',
        p_client_request_id: input.client_request_id,
      });
      if (error) throw new SupabaseDataError(error.message);
      return data as { id: string; ticket_number: string; duplicate: boolean };
    },
    async listMyTickets() {
      const { data, error } = await client.from('support_tickets').select('*').order('updated_at', { ascending: false }).limit(200);
      assertNoError(error, 'support.listMyTickets');
      return (data ?? []) as import('../adapter').SupportTicketRow[];
    },
    async getTicket(id) {
      const { data, error } = await client.from('support_tickets').select('*').eq('id', id).maybeSingle();
      assertNoError(error, 'support.getTicket');
      return (data ?? null) as import('../adapter').SupportTicketRow | null;
    },
    async listMessages(ticket_id) {
      const { data, error } = await client.from('support_messages').select('*').eq('ticket_id', ticket_id).order('created_at').limit(1000);
      assertNoError(error, 'support.listMessages');
      return (data ?? []) as import('../adapter').SupportMessageRow[];
    },
    async listAttachments(ticket_id) {
      const { data, error } = await client.from('support_attachments').select('*').eq('ticket_id', ticket_id).order('created_at');
      assertNoError(error, 'support.listAttachments');
      return (data ?? []) as import('../adapter').SupportAttachmentRow[];
    },
    async listActivity(ticket_id) {
      const { data, error } = await client.from('support_activity').select('*').eq('ticket_id', ticket_id).order('created_at');
      assertNoError(error, 'support.listActivity');
      return (data ?? []) as import('../adapter').SupportActivityRow[];
    },
    async addMessage(ticket_id, message) {
      const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_add_message', { p_ticket_id: ticket_id, p_message: message });
      if (error) throw new SupabaseDataError(error.message);
      return data as { id: string; status: import('../adapter').SupportStatus };
    },
    async uploadAttachment(ticket_id, message_id, file, mime) {
      const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
      // The server accepts only '<ticket_id>/<uuid>.<ext>': no user-chosen names in paths.
      const path = `${ticket_id}/${crypto.randomUUID()}.${ext}`;
      const up = await client.storage.from('support-attachments').upload(path, file, { contentType: mime, upsert: false });
      if (up.error) throw new SupabaseDataError(`support.upload: ${up.error.message}`);
      const { error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_register_attachment', {
        p_ticket_id: ticket_id, p_message_id: message_id, p_storage_path: path,
        p_filename: file.name, p_mime_type: mime, p_file_size: file.size,
      });
      if (error) throw new SupabaseDataError(error.message);
    },
    async attachmentUrl(storage_path) {
      const { data, error } = await client.storage.from('support-attachments').createSignedUrl(storage_path, 300);
      if (error || !data?.signedUrl) throw new SupabaseDataError(`support.attachmentUrl: ${error?.message ?? 'no url'}`);
      return data.signedUrl;
    },
    async markRead(ticket_id) {
      const { error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_mark_read', { p_ticket_id: ticket_id });
      if (error) throw new SupabaseDataError(error.message);
    },
    async unreadCounts() {
      const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_unread_counts');
      if (error) throw new SupabaseDataError(error.message);
      const d = (data ?? {}) as { mine?: number; inbox?: number; is_operator?: boolean };
      return { mine: Number(d.mine ?? 0), inbox: Number(d.inbox ?? 0), is_operator: !!d.is_operator };
    },
    async userSetStatus(ticket_id, action) {
      const { error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_user_set_status', { p_ticket_id: ticket_id, p_action: action });
      if (error) throw new SupabaseDataError(error.message);
    },
    async inbox(f) {
      const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_inbox', {
        p_status: f.status || null, p_category: f.category || null, p_priority: f.priority || null,
        p_search: f.search || null, p_limit: f.limit ?? 50, p_offset: f.offset ?? 0,
      });
      if (error) throw new SupabaseDataError(error.message);
      return (data ?? []) as import('../adapter').SupportInboxRow[];
    },
    async operatorUpdate(ticket_id, patch) {
      const { error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_operator_update', {
        p_ticket_id: ticket_id, p_status: patch.status ?? null, p_priority: patch.priority ?? null,
        p_assign: !!patch.assign, p_assigned_to: patch.assigned_to ?? null,
      });
      if (error) throw new SupabaseDataError(error.message);
    },
    async ticketContext(ticket_id) {
      const { data, error } = await (client.rpc as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)('support_ticket_context', { p_ticket_id: ticket_id });
      if (error) throw new SupabaseDataError(error.message);
      return data as import('../adapter').SupportTicketContext;
    },
  };
}

// ── Header search (Ctrl+K), 2026-12-03 ──────────────────────────────
export function globalSearchApi(ctx: AdapterContext): DataAdapter['globalSearch'] {
  const { client } = ctx;
  return {
    async documents(company_id, query, kinds, per_kind = 5) {
      type Hit = import('../adapter').GlobalSearchHit;
      const pat = searchPatterns(query);
      if (!pat || kinds.length === 0) return [];
      const want = new Set(kinds);
      const or = (codeCols: string[], textCols: string[]) => [
        ...codeCols.map(c => `${c}.ilike."${pat.code}"`),
        ...textCols.map(c => `${c}.ilike."${pat.text}"`),
      ].join(',');

      const docJobs = GLOBAL_DOC_SPECS
        .filter(sp => sp.kinds.some(k => want.has(k)))
        .map(async (sp): Promise<Hit[]> => {
          const cols = ['id', 'date', 'status', sp.number, ...sp.text, sp.amount, sp.currency ? 'currency' : null,
            sp.table === 'payments' ? 'type' : null,
            `party:${sp.party} (name, type)`].filter(Boolean).join(', ');
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the table and its embedded join are picked at run time; the generated row types cannot follow
          let q = (client.from(sp.table as 'invoices') as any)
            .select(cols)
            .eq('company_id', company_id)
            .or(or([sp.number], sp.text));
          // A payment's page follows its direction; when both kinds are not
          // wanted, ask only for the wanted direction.
          if (sp.table === 'payments' && !(want.has('customer_payment') && want.has('vendor_payment'))) {
            q = q.eq('type', want.has('customer_payment') ? 'inbound' : 'outbound');
          }
          // Ask for more than shown: the loose number pattern over-matches and
          // rankMatches keeps the close ones (newest first within each).
          const { data, error } = await q.order('date', { ascending: false }).limit(per_kind * 4);
          assertNoError(error as Error | null, `globalSearch.${sp.table}`);
          const rows = rankMatches((data ?? []) as Array<Record<string, unknown>>, pat.key,
            r => [sp.number, ...sp.text].map(c => r[c] as string | null), per_kind);
          return rows.map((r) => {
            const party = r.party as { name?: string | null } | null;
            const kind: import('../adapter').GlobalSearchKind = sp.table === 'payments'
              ? (r.type === 'inbound' ? 'customer_payment' : 'vendor_payment')
              : sp.kinds[0];
            return {
              kind, id: String(r.id), title: String(r[sp.number] ?? ''),
              party: party?.name ?? null,
              date: (r.date as string | null) ?? null,
              amount: sp.amount ? Number(r[sp.amount] ?? 0) : null,
              currency: sp.currency ? ((r.currency as string | null) ?? null) : null,
              status: (r.status as string | null) ?? null,
            };
          }).filter(h => want.has(h.kind));
        });

      const empJob = want.has('employee') ? (async (): Promise<Hit[]> => {
        const { data, error } = await client.from('employees')
          .select('id, code, name, name_ar, phone, email')
          .eq('company_id', company_id)
          .or(or(['code'], ['name', 'name_ar', 'phone', 'email']))
          .order('name')
          .limit(per_kind * 4);
        assertNoError(error as Error | null, 'globalSearch.employees');
        type Emp = { id: string; code: string | null; name: string; name_ar: string | null; phone: string | null; email: string | null };
        const rows = rankMatches((data ?? []) as Emp[], pat.key, e => [e.code, e.name, e.name_ar, e.phone, e.email], per_kind);
        return rows.map(e => ({
          kind: 'employee' as const, id: e.id, title: e.name, party: e.code,
          date: null, amount: null, currency: null, status: null,
        }));
      })() : Promise.resolve([] as Hit[]);

      return (await Promise.all([...docJobs, empJob])).flat();
    },
  };
}
