/**
 * One product in a picker (2026-12-18): shown as "SKU  Name", and found by
 * its SKU, name, part number (oe_number), cross-reference numbers and
 * barcode. Before this, the pickers on quotes, orders, bills, receipts and
 * stock forms only searched SKU + name, so a part number typed in the line
 * found nothing.
 */
import type { SearchableSelectOption } from '@/ui/searchable-select';

interface ProductLike {
  id: string;
  sku: string;
  name: string;
  oe_number?: string | null;
  replacement_numbers?: string[] | null;
  barcode?: string | null;
}

export function productOption(p: ProductLike, sep = '  '): SearchableSelectOption {
  const keywords = [p.oe_number, ...(p.replacement_numbers ?? []), p.barcode]
    .filter((k): k is string => !!k && k.trim() !== '');
  return { value: p.id, label: `${p.sku}${sep}${p.name}`, keywords };
}
