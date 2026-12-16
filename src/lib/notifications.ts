/**
 * useNotifications — derives a unified Notification[] from existing app data
 * (overdue invoices, low-stock items, today's payments). No DB schema
 * needed; we just query the data the user already has and compose alerts.
 *
 * Read-state persists in localStorage per company (key includes company_id),
 * keyed by deterministic notification IDs so a re-fetch doesn't resurface
 * something the user already dismissed.
 *
 * Refetch cadence: 60s while the tab is focused. React Query handles the
 * timer and cache.
 */
import { useEffect, useState, useMemo, useCallback } from 'react';
import { ccy as ccyLabel, moneyLabel } from '@/lib/currency-display';
import { docRoute } from '@/components/approvals/approval-lists';
import { useQuery } from '@tanstack/react-query';
import { getAdapter } from '@/data';
import { useAuthStore } from '@/store/auth';
import i18next from 'i18next';
import { useTranslation } from 'react-i18next';
import { WHATS_NEW_DATE, WHATS_NEW_ID, whatsNewInBell } from '@/lib/whats-new';
import { moneyFractionDigits } from '@/lib/money';

export type NotificationSeverity = 'info' | 'warning' | 'danger';
export type NotificationKind = 'overdue_invoice' | 'low_stock' | 'payment_received' | 'new_signup' | 'approval_waiting' | 'approval_decided' | 'whats_new';

export interface Notification {
  /** Stable per (kind + entity) — e.g. "overdue-invoice-<uuid>". Used for read-state. */
  id: string;
  kind: NotificationKind;
  severity: NotificationSeverity;
  title: string;
  detail: string;
  /** App route to navigate to when clicked */
  href: string;
  /** Timestamp for sort ordering — ISO date (epoch fallback for client-only events) */
  createdAt: string;
}

const REFETCH_MS = 60_000; // 1 minute

function readStorageKey(company_id: string) {
  return `stockbolt-read-notif-${company_id}`;
}

function loadReadIds(company_id: string): Set<string> {
  try {
    const raw = localStorage.getItem(readStorageKey(company_id));
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(arr);
  } catch {
    return new Set();
  }
}

function saveReadIds(company_id: string, ids: Set<string>) {
  try {
    localStorage.setItem(readStorageKey(company_id), JSON.stringify(Array.from(ids)));
  } catch {
    // ignore quota / private-mode errors
  }
}

function fmtAmount(n: number): string {
  return n.toLocaleString('en-US', moneyFractionDigits());
}

/**
 * Pulls all the underlying data once per refetch interval and composes a
 * sorted Notification[]. The hook also exposes read/unread bookkeeping that
 * mutates localStorage and the in-memory Set.
 */
export function useNotifications() {
  const company_id = useAuthStore((s) => s.company_id);
  const { t } = useTranslation();

  // In-memory mirror of the localStorage read-set. Tracked in state so the
  // dropdown re-renders when a notification is marked read.
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (company_id) setReadIds(loadReadIds(company_id));
  }, [company_id]);

  // phase141 — platform owners also get a bell entry for every new sign-up.
  const { data: isPlatformAdmin = false } = useQuery({
    queryKey: ['is_platform_admin'],
    queryFn: () => getAdapter().admin.isPlatformAdmin(),
    enabled: !!company_id,
    staleTime: 10 * 60 * 1000,
  });

  const { data: alerts, isLoading } = useQuery({
    queryKey: ['notifications', company_id, isPlatformAdmin],
    enabled: !!company_id,
    refetchInterval: REFETCH_MS,
    refetchOnWindowFocus: true,
    staleTime: 30_000,
    queryFn: async (): Promise<Notification[]> => {
      const out: Notification[] = [];
      const today = new Date().toISOString().slice(0, 10);
      const adapter = getAdapter();

      // ── 1. Overdue invoices (past due_date, outstanding > 0) ────────────
      try {
        const confirmedInvoices = await adapter.invoices.list(company_id!, 'confirmed');
        const overdue = confirmedInvoices.filter(
          (inv) => inv.due_date && (inv.due_date as unknown as string) < today,
        );
        if (overdue.length > 0) {
          // Determine outstanding for each by querying allocations in one shot
          const ids = overdue.map((inv) => inv.id);
          // Use the existing "open invoices" helper concept: fetch allocations
          // for these invoices. We don't have a direct method, so we go through
          // the contacts (one per customer) — but that's N queries. Simpler:
          // accept the listOpenForContact approach is per-contact. For the
          // bell we'll just trust total_amount as an upper bound and surface
          // every overdue invoice; this may overcount fully-paid-but-overdue
          // invoices slightly. For accuracy, we use the same listOpenForContact
          // per unique contact_id and intersect.
          const byContact: Record<string, typeof overdue> = {};
          for (const inv of overdue) {
            if (!byContact[inv.contact_id]) byContact[inv.contact_id] = [];
            byContact[inv.contact_id].push(inv);
          }
          const truly: typeof overdue = [];
          await Promise.all(
            Object.keys(byContact).map(async (contactId) => {
              const open = await adapter.invoices.listOpenForContact(company_id!, contactId);
              const openIdSet = new Set(open.filter((o) => o.outstanding > 0.01).map((o) => o.id));
              for (const inv of byContact[contactId]) {
                if (openIdSet.has(inv.id)) truly.push(inv);
              }
            }),
          );
          for (const inv of truly) {
            const dueStr = (inv.due_date as unknown as string) ?? '';
            out.push({
              id: `overdue-invoice-${inv.id}`,
              kind: 'overdue_invoice',
              severity: 'danger',
              title: `Invoice ${inv.invoice_number} is overdue`,
              detail: `${ccyLabel(inv.currency)} ${fmtAmount(Number(inv.total_amount))} · due ${dueStr}`,
              href: `/sales/invoices/${inv.id}`,
              createdAt: dueStr || today,
            });
          }
          // Keep the array bounded so a noisy AR doesn't blow up the dropdown
          if (out.length > 50) out.length = 50;
          // Note: ids variable retained for future per-id allocation queries
          void ids;
        }
      } catch {
        // ignore — surface no overdue notifications if the underlying query fails
      }

      // ── 2. Low stock items (running_qty <= min_stock_level, min > 0) ───
      try {
        const reorder = await adapter.reports.getReorderReport(company_id!);
        for (const r of reorder.slice(0, 20)) {
          out.push({
            id: `low-stock-${r.product_id}-${r.warehouse_id}`,
            kind: 'low_stock',
            severity: 'warning',
            title: `${r.product_name} is low on stock`,
            detail: `${r.qty_on_hand} on hand · min ${r.min_stock_level} (${r.warehouse_name})`,
            href: `/products/${r.product_id}`,
            createdAt: today,
          });
        }
      } catch {
        // ignore
      }

      // ── 3. Payments received today (inbound, confirmed, dated today) ───
      try {
        const payments = await adapter.payments.list(company_id!, 'inbound');
        const todaysConfirmed = payments.filter(
          (p) => p.status === 'confirmed' && (p.date as unknown as string) === today,
        );
        for (const p of todaysConfirmed.slice(0, 20)) {
          out.push({
            id: `payment-received-${p.id}`,
            kind: 'payment_received',
            severity: 'info',
            title: `Payment ${p.payment_number} received`,
            detail: `${ccyLabel(p.currency)} ${fmtAmount(Number(p.amount))}`,
            href: `/sales/payments/${p.id}`,
            createdAt: p.created_at ?? today,
          });
        }
      } catch {
        // ignore
      }

      // ── 4. New sign-ups (platform owners only; the RPC refuses anyone else) ─
      if (isPlatformAdmin) {
        try {
          const since = new Date(Date.now() - 7 * 86400_000).toISOString();
          const signups = await adapter.admin.recentSignups(since);
          for (const s of signups.slice(0, 20)) {
            out.push({
              id: `new-signup-${s.id}`,
              kind: 'new_signup',
              severity: 'info',
              title: i18next.t('adminOcean.bell_title'),
              detail: s.full_name ? `${s.full_name} · ${s.email}` : s.email,
              href: '/admin',
              createdAt: s.created_at,
            });
          }
        } catch {
          // ignore — no alerts if the call fails
        }
      }

      // ── 5. Approvals (phase145): waiting for me, and my requests decided this week ─
      try {
        const waiting = await adapter.approvals.list('waiting');
        for (const r of waiting.slice(0, 20)) {
          out.push({
            id: `approval-waiting-${r.id}-${r.assignee_employee_id ?? ''}`,
            kind: 'approval_waiting',
            severity: 'warning',
            title: i18next.t('apprOcean.bell_waiting'),
            detail: `${r.doc_number ?? ''} · ${moneyLabel(r.amount_doc ?? r.amount_base, r.currency ?? undefined)} · ${r.submitted_by ?? ''}`,
            href: docRoute(r.doc_type, r.doc_id),
            createdAt: r.created_at,
          });
        }
        const weekAgo = Date.now() - 7 * 86400_000;
        const mine = await adapter.approvals.list('mine');
        for (const r of mine.filter((x) => (x.status === 'approved' || x.status === 'rejected')
                                       && x.decided_at && new Date(x.decided_at).getTime() >= weekAgo).slice(0, 20)) {
          out.push({
            id: `approval-decided-${r.id}`,
            kind: 'approval_decided',
            severity: r.status === 'rejected' ? 'danger' : 'info',
            title: r.status === 'rejected' ? i18next.t('apprOcean.bell_rejected') : i18next.t('apprOcean.bell_approved'),
            detail: `${r.doc_number ?? ''} · ${moneyLabel(r.amount_doc ?? r.amount_base, r.currency ?? undefined)}`,
            href: docRoute(r.doc_type, r.doc_id),
            createdAt: r.decided_at!,
          });
        }
      } catch {
        // ignore — no approval alerts if the call fails
      }

      // Sort by createdAt descending (newest first), with danger > warning > info
      // as a stable secondary tie-break.
      const severityRank: Record<NotificationSeverity, number> = { danger: 0, warning: 1, info: 2 };
      out.sort((a, b) => {
        if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
        return severityRank[a.severity] - severityRank[b.severity];
      });
      return out;
    },
  });

  // The update news stays on top, so a long list of alerts cannot bury it.
  const raw = useMemo((): Notification[] => [
    ...(whatsNewInBell() ? [{
      id: WHATS_NEW_ID, kind: 'whats_new' as const, severity: 'info' as const,
      title: t('whatsNew.title'), detail: t('whatsNew.bell'), href: '/whats-new', createdAt: WHATS_NEW_DATE,
    }] : []),
    ...(alerts ?? []),
  ], [alerts, t]);

  // Mark a single id as read
  const markRead = useCallback((id: string) => {
    if (!company_id) return;
    setReadIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      saveReadIds(company_id, next);
      return next;
    });
  }, [company_id]);

  // Mark all currently-displayed as read
  const markAllRead = useCallback(() => {
    if (!company_id) return;
    setReadIds((prev) => {
      const next = new Set(prev);
      for (const n of raw) next.add(n.id);
      saveReadIds(company_id, next);
      return next;
    });
  }, [company_id, raw]);

  // Clear the read-set entirely (useful for testing)
  const clearRead = useCallback(() => {
    if (!company_id) return;
    setReadIds(new Set());
    saveReadIds(company_id, new Set());
  }, [company_id]);

  // Augment notifications with isRead, then expose unread count
  const notifications = useMemo(() =>
    raw.map((n) => ({ ...n, isRead: readIds.has(n.id) })),
  [raw, readIds]);

  const unreadCount = useMemo(() =>
    notifications.reduce((s, n) => s + (n.isRead ? 0 : 1), 0),
  [notifications]);

  return {
    notifications,
    unreadCount,
    isLoading,
    markRead,
    markAllRead,
    clearRead,
  };
}
