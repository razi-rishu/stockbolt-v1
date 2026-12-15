import { useQuery } from '@tanstack/react-query';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';

/**
 * phase219 — how much of a product is held for confirmed sales orders and not
 * invoiced yet. `skip_order` leaves one order out: the one being edited or
 * invoiced does not stand in its own way.
 */
export function useReservedStock(skip_order?: string | null): { reserved: (product_id: string | null | undefined) => number } {
  const company_id = useAuthStore((s) => s.company_id);
  const { data } = useQuery({
    queryKey: ['reserved_stock', company_id],
    queryFn: () => getAdapter().salesOrders.reserved(),
    enabled: !!company_id,
  });
  const { data: own = [] } = useQuery({
    queryKey: ['sales_order_progress', skip_order],
    queryFn: () => getAdapter().salesOrders.progress(skip_order!),
    enabled: !!skip_order,
  });
  const { data: order } = useQuery({
    queryKey: ['sales_order', skip_order],
    queryFn: () => getAdapter().salesOrders.getById(skip_order!),
    enabled: !!skip_order,
  });
  return {
    reserved: (product_id) => {
      if (!product_id) return 0;
      const total = data?.[product_id]?.total ?? 0;
      const mine = order?.status === 'confirmed' ? own.find((p) => p.product_id === product_id) : undefined;
      return Math.max(total - (mine ? Math.max(mine.ordered - mine.invoiced, 0) : 0), 0);
    },
  };
}
