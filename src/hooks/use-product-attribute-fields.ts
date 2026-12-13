/**
 * phase203 — the extra product fields the active company sees: the fields of
 * the industries in its business setup, minus those it turned off in
 * Settings → Inventory. No business setup (or still loading) = no fields, so
 * the product form looks exactly as it did before phase203.
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { useInventorySettings } from '@/hooks/use-inventory-settings';
import { industryAttributeFields, type AttributeField } from '@/lib/product-attributes';

export interface ProductAttributeFields {
  /** Offered and not turned off: what the product form shows. */
  fields: AttributeField[];
  /** Everything the company's industries offer, turned-off ones included (Settings). */
  offered: AttributeField[];
}

export function useProductAttributeFields(): ProductAttributeFields {
  const company_id = useAuthStore((s) => s.company_id);
  const { hidden_product_fields } = useInventorySettings();
  // Same cached query as useEnabledModules.
  const { data: config } = useQuery({
    queryKey: ['company_configuration', company_id],
    queryFn:  () => getAdapter().companyConfiguration.get(company_id!),
    enabled:  !!company_id,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
  return useMemo(() => {
    const offered = industryAttributeFields(config?.activity_keys);
    const hidden = new Set(hidden_product_fields);
    return { offered, fields: offered.filter((f) => !hidden.has(f.key)) };
  }, [config?.activity_keys, hidden_product_fields]);
}
