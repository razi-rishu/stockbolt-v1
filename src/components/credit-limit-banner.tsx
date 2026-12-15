/**
 * The customer's credit limit against what they owe (phase217). Shown by the
 * invoice and quote editors. It never stops a save by itself: when the company
 * blocks, the database refuses to confirm and this says so beforehand.
 */
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AlertTriangle } from 'lucide-react';
import { getAdapter } from '@/data/index';
import type { ContactRow } from '@/data/adapter';
import { ccy as ccyLabel } from '@/lib/currency-display';
import { fmtMoney, moneyEpsilon } from '@/lib/money';

interface CheckParams {
  customer: ContactRow | undefined;
  /** This document's total. */
  adding: number;
  /** Open-invoice balance, used until the server answers. */
  fallback_owed: number;
  except_invoice_id?: string;
}

export function useCreditCheck({ customer, adding, fallback_owed, except_invoice_id }: CheckParams) {
  const { data: status } = useQuery({
    queryKey: ['customer_credit_status', customer?.id, except_invoice_id ?? null],
    queryFn: () => getAdapter().contacts.getCreditStatus(customer!.id, except_invoice_id),
    enabled: !!customer && Number(customer.credit_limit ?? 0) > 0,
    staleTime: 0,
    retry: false,
  });
  const limit = Number(customer?.credit_limit ?? 0);
  const owed = status?.owed ?? fallback_owed;
  const after = owed + adding;
  return {
    limit,
    owed,
    after,
    over: after - limit,
    is_over: limit > 0 && after - limit > moneyEpsilon(),
    /** Confirming will be refused for this user. */
    blocked: status?.mode === 'block' && !status.can_override,
    blocking: status?.mode === 'block',
  };
}

interface BannerProps {
  check: ReturnType<typeof useCreditCheck>;
  name: string;
  currency: string;
  adding: number;
  document: 'invoice' | 'quote';
}

export function CreditLimitBanner({ check, name, currency, adding, document }: BannerProps) {
  const { t } = useTranslation();
  if (!check.is_over) return null;
  const figures = {
    name, limit: `${ccyLabel(currency)} ${fmtMoney(check.limit)}`, current: fmtMoney(check.owed),
    total: fmtMoney(adding), projected: fmtMoney(check.after), over: fmtMoney(check.over),
  };
  const blocked = check.blocked && document === 'invoice';
  return (
    <div className={`sb-alert ${blocked ? 'sb-alert-danger' : 'sb-alert-warn'}`} style={{ fontWeight: 400 }}
      role="status" data-testid="credit-limit-banner">
      <p style={{ margin: 0, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
        <AlertTriangle size={16} aria-hidden="true" /> {t('invOcean.over_limit')}
      </p>
      <p style={{ margin: '4px 0 0' }}>
        {document === 'quote' ? t('quoteOcean.over_limit_body', figures) : t('invOcean.over_limit_body', figures)}
      </p>
      <p style={{ margin: '4px 0 0', fontSize: 13 }}>
        {document === 'quote' ? t('quoteOcean.over_limit_hint')
          : blocked ? t('invOcean.over_limit_blocked')
          : check.blocking ? t('invOcean.over_limit_admin')
          : t('invOcean.over_limit_hint')}
      </p>
    </div>
  );
}
