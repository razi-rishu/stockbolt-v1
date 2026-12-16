/**
 * phase222 — whether the part number / SKU rules are on for this company, and
 * the live duplicate check a product form runs while the user types.
 */
import { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { getAdapter } from '@/data/index';
import { useAuthStore } from '@/store/auth';
import { judgePart, partLookup, type PartBrand, type PartValues, type PartVerdict } from '@/lib/part-rules';

/** Off while loading or when it cannot be read: the database still refuses what it must. */
export function usePartRules(): boolean {
  const company_id = useAuthStore((s) => s.company_id);
  const { data } = useQuery({
    queryKey: ['part_rules', company_id],
    queryFn: () => getAdapter().products.partRulesOn(),
    enabled: !!company_id,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
  return data === true;
}

export interface PartCheck extends PartVerdict {
  /** The answer for what is typed right now has not arrived yet. */
  checking: boolean;
}

export function usePartCheck(
  values: PartValues, brands: PartBrand[], opts: { enabled: boolean; original?: PartValues | null; exclude_id?: string },
): PartCheck {
  const company_id = useAuthStore((s) => s.company_id);
  const { enabled, original, exclude_id } = opts;
  const now = JSON.stringify(partLookup(values, original));
  const [asked, setAsked] = useState(now);
  useEffect(() => {
    const id = setTimeout(() => setAsked(now), 300);
    return () => clearTimeout(id);
  }, [now]);
  const look = useMemo(() => JSON.parse(asked) as ReturnType<typeof partLookup>, [asked]);
  const needed = enabled && !!company_id && (!!look.sku || look.numbers.length > 0);
  const { data, isFetching } = useQuery({
    queryKey: ['part_check', company_id, asked, exclude_id ?? null],
    queryFn: () => getAdapter().products.checkPart({ ...look, exclude_id }),
    enabled: needed,
    staleTime: 0,
    gcTime: 60 * 1000,
    placeholderData: keepPreviousData,
  });
  const verdict = useMemo<PartVerdict>(
    () => enabled ? judgePart(values, (needed && data) || [], brands, original)
      : { problem: null, sku_hit: null, number_hits: [], brand_without_code: null },
    [enabled, values, needed, data, brands, original],
  );
  return { ...verdict, checking: enabled && (asked !== now || (needed && isFetching)) };
}
