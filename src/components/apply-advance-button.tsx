import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { Button } from '@/ui/button';
import { moneyEpsilon } from '@/lib/money';

/**
 * "This customer / supplier has money on account, use it against this
 * document." Opens the Apply credit page (phase227) with this invoice or
 * bill already chosen, where ALL of the contact's credit can be used —
 * not only the newest payment, as the old pop-up did.
 *
 * Renders nothing when there is no credit or nothing is owed, so the action
 * bar only grows a button when the button can actually do something.
 */
export function ApplyAdvanceButton({
  side, contactId, docId, outstanding,
}: {
  side: 'customer' | 'vendor';
  contactId: string | null | undefined;
  docId: string;
  /** What is still owed on THIS document. */
  outstanding: number;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const company_id = useAuthStore(s => s.company_id);
  const account = side === 'vendor' ? '1400' : '2400';

  const { data: credit = 0 } = useQuery<number>({
    queryKey: ['advance_balance', company_id, contactId, account],
    queryFn: () => getAdapter().contacts.getAdvanceBalance(company_id!, contactId!, account),
    enabled: !!company_id && !!contactId && outstanding > moneyEpsilon(),
  });

  if (!contactId || outstanding <= moneyEpsilon() || credit <= moneyEpsilon()) return null;

  const base = side === 'customer' ? '/sales' : '/purchasing';
  return (
    <Button
      size="sm"
      variant="secondary"
      onClick={() => navigate(`${base}/apply-credit/${contactId}?doc=${docId}`)}
      title={t('applyCredit.sources_hint')}
    >
      {t('customer360.apply_credit')}
    </Button>
  );
}
