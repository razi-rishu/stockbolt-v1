/** Shared by the loan dialogs, the loans table and the profile card. */
import { useQueryClient } from '@tanstack/react-query';
import { useInvalidateBooks } from '@/hooks/use-invalidate-books';

import { moneyFractionDigits } from '@/lib/money';
export const fmtMoney = (n: number) => n.toLocaleString('en-US', moneyFractionDigits());

/** After giving or voiding a loan: lists, balances and the books. */
export function useLoanRefresh() {
  const qc = useQueryClient();
  const books = useInvalidateBooks();
  return async () => {
    for (const k of ['employee-loans', 'loan-balance', 'payroll_run_items']) qc.invalidateQueries({ queryKey: [k] });
    await books();
  };
}
