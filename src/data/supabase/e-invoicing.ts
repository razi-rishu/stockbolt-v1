/** E-invoices, ZATCA and e-way bills. */
import { sha256Hex } from '@/lib/einvoice';
import { WEB_ORIGIN, isNative } from '@/lib/platform';
import type {
  DataAdapter, EInvoiceActionResult, EInvoiceCompliance, EInvoiceDocumentRow,
  EInvoiceInboundDocument, EInvoiceProviderAccount, EInvoiceSendResult, EwayBillRow,
  EwayBillTransportInput, MarkEInvoiceSubmittedInput, RecordEInvoiceInput, ZatcaCheckResult,
  ZatcaDevice, ZatcaDocumentState, ZatcaOnboardResult, ZatcaPendingDocument, ZatcaSendResult,
} from '../adapter';
import { ZatcaOnboardError } from '../adapter';
import type { AdapterContext } from './context';
import { SupabaseDataError, assertNoError, isMissingRelation } from './shared';

// ── AC-4C: e-invoice document register ────────────────────────────────
// Read-only table (RLS); all writes go through SECURITY DEFINER RPCs gated
// by sales.write. Reads degrade gracefully until phase59 is applied.
export function eInvoicesApi(ctx: AdapterContext): DataAdapter['eInvoices'] {
  const { client } = ctx;
  return {
    async getForInvoice(invoice_id): Promise<EInvoiceDocumentRow | null> {
      const { data, error } = await client
        .from('e_invoice_documents')
        .select('*')
        .eq('invoice_id', invoice_id)
        .not('status', 'in', '(superseded,cancelled)')
        .order('generated_at', { ascending: false })
        .limit(1);
      if (error) {
        if (isMissingRelation(error)) return null;
        throw new SupabaseDataError(`eInvoices.getForInvoice: ${error.message}`);
      }
      return ((data ?? [])[0] ?? null) as unknown as EInvoiceDocumentRow | null;
    },

    async listForInvoice(invoice_id): Promise<EInvoiceDocumentRow[]> {
      const { data, error } = await client
        .from('e_invoice_documents')
        .select('*')
        .eq('invoice_id', invoice_id)
        .order('generated_at', { ascending: false });
      if (error) {
        if (isMissingRelation(error)) return [];
        throw new SupabaseDataError(`eInvoices.listForInvoice: ${error.message}`);
      }
      return (data ?? []) as unknown as EInvoiceDocumentRow[];
    },

    async record(input: RecordEInvoiceInput): Promise<EInvoiceActionResult> {
      const content_hash = await sha256Hex(input.payload);
      const { data, error } = await client.rpc('record_einvoice_document', {
        p_invoice_id: input.invoice_id,
        p_format: input.format,
        p_jurisdiction: input.jurisdiction,
        p_payload: input.payload,
        p_content_hash: content_hash,
      });
      if (error) throw new SupabaseDataError(`eInvoices.record: ${error.message}`);
      return data as unknown as EInvoiceActionResult;
    },

    async markSubmitted(input: MarkEInvoiceSubmittedInput): Promise<EInvoiceActionResult> {
      const { data, error } = await client.rpc('mark_einvoice_submitted', {
        p_document_id: input.document_id,
        p_irn: input.irn ?? null,
        p_ack_no: input.ack_no ?? null,
        p_ack_date: input.ack_date ?? null,
        p_qr_data: input.qr_data ?? null,
        p_reference: input.reference ?? null,
      });
      if (error) throw new SupabaseDataError(`eInvoices.markSubmitted: ${error.message}`);
      return data as unknown as EInvoiceActionResult;
    },

    async cancel(document_id, reason): Promise<EInvoiceActionResult> {
      const { data, error } = await client.rpc('cancel_einvoice_document', {
        p_document_id: document_id,
        p_reason: reason ?? null,
      });
      if (error) throw new SupabaseDataError(`eInvoices.cancel: ${error.message}`);
      return data as unknown as EInvoiceActionResult;
    },

    // ── phase174 — send through the company's provider ───────────────────
    // A server function (api/einvoice/send) does the sending: it holds the
    // server key and reads the provider key from Vault. The app runs at
    // https://localhost on Android, so it calls the website by full address.
    async send(document_id): Promise<EInvoiceSendResult> {
      const { data } = await client.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new SupabaseDataError('Not signed in.');
      const base = isNative() ? WEB_ORIGIN : '';
      let res: Response;
      try {
        res = await fetch(`${base}/api/einvoice/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ document_id }),
        });
      } catch {
        throw new SupabaseDataError('Could not reach the e-invoicing service. Check your connection and try again.');
      }
      const json = await res.json().catch(() => ({})) as EInvoiceSendResult & { error?: string };
      if (!res.ok) throw new SupabaseDataError(json.error ?? `Sending failed (${res.status}).`);
      return json;
    },

    // ── phase173 — e-credit notes ────────────────────────────────────────
    async getForCreditNote(credit_note_id): Promise<EInvoiceDocumentRow | null> {
      const { data, error } = await client
        .from('e_invoice_documents')
        .select('*')
        .eq('credit_note_id', credit_note_id)
        .not('status', 'in', '(superseded,cancelled)')
        .order('generated_at', { ascending: false })
        .limit(1);
      if (error) {
        if (isMissingRelation(error)) return null;
        throw new SupabaseDataError(`eInvoices.getForCreditNote: ${error.message}`);
      }
      return ((data ?? [])[0] ?? null) as unknown as EInvoiceDocumentRow | null;
    },

    async listForCreditNote(credit_note_id): Promise<EInvoiceDocumentRow[]> {
      const { data, error } = await client
        .from('e_invoice_documents')
        .select('*')
        .eq('credit_note_id', credit_note_id)
        .order('generated_at', { ascending: false });
      if (error) {
        if (isMissingRelation(error)) return [];
        throw new SupabaseDataError(`eInvoices.listForCreditNote: ${error.message}`);
      }
      return (data ?? []) as unknown as EInvoiceDocumentRow[];
    },

    async recordCreditNote(input): Promise<EInvoiceActionResult> {
      const content_hash = await sha256Hex(input.payload);
      const { data, error } = await client.rpc('record_credit_note_einvoice', {
        p_credit_note_id: input.credit_note_id,
        p_format: input.format,
        p_jurisdiction: input.jurisdiction,
        p_payload: input.payload,
        p_content_hash: content_hash,
      });
      if (error) throw new SupabaseDataError(`eInvoices.recordCreditNote: ${error.message}`);
      return data as unknown as EInvoiceActionResult;
    },
  };
}

// ── phase174 — e-invoicing service provider ──────────────────────────
export function eInvoiceProvidersApi(ctx: AdapterContext): DataAdapter['eInvoiceProviders'] {
  const { client } = ctx;
  return {
    async get(): Promise<EInvoiceProviderAccount | null> {
      const { data, error } = await (client.from('einvoice_provider_accounts' as never) as unknown as {
        select: (c: string) => { maybeSingle: () => Promise<{ data: unknown; error: { message: string } | null }> };
      }).select('company_id, provider, environment, participant_id, status, connected_at').maybeSingle();
      if (error) {
        if (isMissingRelation(error)) return null;
        throw new SupabaseDataError(`eInvoiceProviders.get: ${error.message}`);
      }
      return (data ?? null) as EInvoiceProviderAccount | null;
    },
    async connect(input): Promise<void> {
      const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>)(
        'set_einvoice_provider', {
          p_provider: input.provider, p_environment: input.environment,
          p_api_key: input.api_key ?? null, p_participant_id: input.participant_id ?? null,
        });
      assertNoError(error, 'eInvoiceProviders.connect');
    },
    async disconnect(): Promise<void> {
      const { error } = await (client.rpc as unknown as (fn: string) => Promise<{ error: { message: string } | null }>)('disconnect_einvoice_provider');
      assertNoError(error, 'eInvoiceProviders.disconnect');
    },
  };
}

// ── phase202 — India e-way bill ──────────────────────────────────────
export function ewayBillsApi(ctx: AdapterContext): DataAdapter['ewayBills'] {
  const { client } = ctx;
  type Q = {
    select: (c: string) => Q; eq: (c: string, v: unknown) => Q; neq: (c: string, v: unknown) => Q;
    insert: (r: Record<string, unknown>) => Q; update: (r: Record<string, unknown>) => Q;
    maybeSingle: () => Promise<{ data: unknown; error: { message: string } | null }>;
    single: () => Promise<{ data: unknown; error: { message: string } | null }>;
    then: Promise<{ error: { message: string } | null }>['then'];
  };
  const tbl = () => client.from('eway_bills' as never) as unknown as Q;
  return {
    async getForInvoice(invoice_id: string) {
      const { data, error } = await tbl().select('*').eq('invoice_id', invoice_id).neq('status', 'cancelled').maybeSingle();
      assertNoError(error, 'ewayBills.getForInvoice');
      return (data ?? null) as EwayBillRow | null;
    },
    async saveDraft(input: { company_id: string; invoice_id: string; id?: string | null; transport: EwayBillTransportInput; payload: unknown }) {
      const fields = { ...input.transport, payload: input.payload };
      const { data, error } = input.id
        ? await tbl().update(fields).eq('id', input.id).select('*').single()
        : await tbl().insert({ ...fields, company_id: input.company_id, invoice_id: input.invoice_id }).select('*').single();
      assertNoError(error, 'ewayBills.saveDraft');
      return data as EwayBillRow;
    },
    async markGenerated(id: string, input: { ewb_number: string; ewb_date: string; valid_until: string | null }) {
      const { data, error } = await tbl().update({ ...input, status: 'generated' }).eq('id', id).select('*').single();
      assertNoError(error, 'ewayBills.markGenerated');
      return data as EwayBillRow;
    },
    async cancel(id: string) {
      const { error } = await tbl().update({ status: 'cancelled' }).eq('id', id);
      assertNoError(error, 'ewayBills.cancel');
    },
  };
}

// ── phase195 — ZATCA (Saudi) onboarding ──────────────────────────────
// The device row is readable without its Vault ids (column grants);
// onboarding runs in a server function (api/zatca/onboard), which makes
// the signing key and talks to ZATCA.
export function zatcaApi(ctx: AdapterContext): DataAdapter['zatca'] {
  const { client } = ctx;
  return {
    async getDevice(): Promise<ZatcaDevice | null> {
      const { data, error } = await (client.from('zatca_devices' as never) as unknown as {
        select: (c: string) => { maybeSingle: () => Promise<{ data: unknown; error: { message: string } | null }> };
      }).select('environment, status, invoice_counter, certificate_expires_at, onboarded_at, checks, last_error, last_attempt_at, auto_retry').maybeSingle();
      if (error) {
        if (isMissingRelation(error)) return null;
        throw new SupabaseDataError(`zatca.getDevice: ${error.message}`);
      }
      return (data ?? null) as ZatcaDevice | null;
    },
    async onboard(input): Promise<ZatcaOnboardResult> {
      const { data } = await client.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new SupabaseDataError('Not signed in.');
      const base = isNative() ? WEB_ORIGIN : '';
      let res: Response;
      try {
        res = await fetch(`${base}/api/zatca/onboard`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(input),
        });
      } catch {
        throw new SupabaseDataError('zatca:unreachable');
      }
      const json = await res.json().catch(() => ({})) as ZatcaOnboardResult & { error?: string; detail?: string; checks?: ZatcaCheckResult[] };
      if (!res.ok) throw new ZatcaOnboardError(json.error ?? `zatca:failed:http_${res.status}`, json.detail ?? null, json.checks ?? []);
      return json;
    },
    // phase196 (Z4) — send through api/zatca/send; errors are 'zatca:<code>'.
    async send(input): Promise<ZatcaSendResult> {
      const { data } = await client.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new SupabaseDataError('Not signed in.');
      const base = isNative() ? WEB_ORIGIN : '';
      let res: Response;
      try {
        res = await fetch(`${base}/api/zatca/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(input),
        });
      } catch {
        throw new SupabaseDataError('zatca:unreachable');
      }
      const json = await res.json().catch(() => ({})) as ZatcaSendResult & { error?: string };
      if (!res.ok) throw new SupabaseDataError(json.error ?? `zatca:failed:http_${res.status}`);
      return json;
    },
    async getDocument(kind, id): Promise<ZatcaDocumentState | null> {
      const { data, error } = await client
        .from('e_invoice_documents')
        .select('id, status, reference_number, error_message, zatca_kind, zatca_icv, zatca_environment, submitted_at, created_at, qr_data')
        .eq('jurisdiction', 'SA_VAT')
        .eq(kind === 'invoice' ? 'invoice_id' : 'credit_note_id', id)
        .order('created_at', { ascending: false })
        .limit(1);
      if (error) {
        if (isMissingRelation(error)) return null;
        throw new SupabaseDataError(`zatca.getDocument: ${error.message}`);
      }
      return ((data ?? [])[0] ?? null) as unknown as ZatcaDocumentState | null;
    },
    async pending(limit = 50): Promise<ZatcaPendingDocument[]> {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(
        'zatca_pending_documents', { p_limit: limit });
      if (error) {
        if (isMissingRelation(error) || /zatca_pending_documents/.test(error.message)) return [];
        throw new SupabaseDataError(`zatca.pending: ${error.message}`);
      }
      return (data ?? []) as ZatcaPendingDocument[];
    },
    async setAutoRetry(on): Promise<void> {
      const { error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>)(
        'zatca_set_auto_retry', { p_on: on });
      assertNoError(error, 'zatca.setAutoRetry');
    },
  };
}

// ── phase175 (E4) — received supplier e-invoices ────────────────────
// Read-only table; every change goes through the purchasing.write RPCs.
export function eInvoiceInboxApi(ctx: AdapterContext): DataAdapter['eInvoiceInbox'] {
  const { client } = ctx;
  const INBOX_COLS = 'id, company_id, provider, provider_message_id, kind, supplier_endpoint, supplier_tax_id, supplier_name, document_number, issue_date, due_date, currency, tax_amount, total_amount, parsed, supplier_id, status, vendor_bill_id, ignore_reason, handled_at, received_at';
  const table = () => client.from('einvoice_inbound_documents' as never) as unknown as {
    select: (c: string) => {
      eq: (k: string, v: string) => {
        order: (c: string, o: { ascending: boolean }) => { limit: (n: number) => Promise<{ data: unknown; error: { message: string } | null }> };
        maybeSingle: () => Promise<{ data: unknown; error: { message: string } | null }>;
      };
      order: (c: string, o: { ascending: boolean }) => { limit: (n: number) => Promise<{ data: unknown; error: { message: string } | null }> };
    };
  };
  const rpc = (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>).bind(client);
  const toDoc = (r: Record<string, unknown>) => ({
    ...r,
    tax_amount: r.tax_amount == null ? null : Number(r.tax_amount),
    total_amount: r.total_amount == null ? null : Number(r.total_amount),
  }) as unknown as EInvoiceInboundDocument;
  return {
    async list(status) {
      const q = table().select(INBOX_COLS);
      const { data, error } = await (status ? q.eq('status', status) : q).order('received_at', { ascending: false }).limit(500);
      if (error) {
        if (isMissingRelation(error)) return [];
        throw new SupabaseDataError(`eInvoiceInbox.list: ${error.message}`);
      }
      return ((data ?? []) as Record<string, unknown>[]).map(toDoc);
    },
    async getById(id) {
      const { data, error } = await table().select(INBOX_COLS).eq('id', id).maybeSingle();
      if (error) throw new SupabaseDataError(`eInvoiceInbox.getById: ${error.message}`);
      return data ? toDoc(data as Record<string, unknown>) : null;
    },
    async getPayload(id) {
      const { data, error } = await table().select('payload').eq('id', id).maybeSingle();
      if (error) throw new SupabaseDataError(`eInvoiceInbox.getPayload: ${error.message}`);
      return ((data as { payload?: string } | null)?.payload) ?? '';
    },
    async record(id, vendor_bill_id) {
      const { error } = await rpc('record_inbound_einvoice', { p_inbound_id: id, p_vendor_bill_id: vendor_bill_id ?? null });
      assertNoError(error, 'eInvoiceInbox.record');
    },
    async ignore(id, reason) {
      const { error } = await rpc('ignore_inbound_einvoice', { p_inbound_id: id, p_reason: reason });
      assertNoError(error, 'eInvoiceInbox.ignore');
    },
    async restore(id) {
      const { error } = await rpc('restore_inbound_einvoice', { p_inbound_id: id });
      assertNoError(error, 'eInvoiceInbox.restore');
    },
  };
}

// ── phase176 (E5) — e-invoicing compliance overview (read-only RPC) ──
export function eInvoiceComplianceApi(ctx: AdapterContext): DataAdapter['eInvoiceCompliance'] {
  const { client } = ctx;
  return {
    async get(from, to): Promise<EInvoiceCompliance> {
      const { data, error } = await (client.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>)(
        'einvoice_compliance', { p_from: from, p_to: to });
      assertNoError(error, 'eInvoiceCompliance.get');
      const r = data as EInvoiceCompliance;
      return {
        ...r,
        problems: (r.problems ?? []).map((p) => ({ ...p, total_amount: Number(p.total_amount) })),
        customers: r.customers ?? [],
        inbox_waiting: Number(r.inbox_waiting ?? 0),
      };
    },
  };
}
