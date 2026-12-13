/**
 * useAutoPartsFields — whether product screens show the auto-parts fields:
 * OE number, replacement numbers, quality tier (genuine / OEM / premium /
 * economy) and vehicle compatibility.
 *
 * They follow the Automotive Parts Catalog module, which the business setup
 * turns on only for automotive activities (spare parts trading, workshops).
 * A construction company, a pharmacy or a consultancy never sees them.
 *
 * A company that never finished the business setup runs with every module on
 * (legacyConfiguration), so every existing auto-parts tenant keeps the fields.
 * Hiding is display only: stored OE numbers stay on the product and searching
 * by them keeps working.
 */
import { useEnabledModules } from '@/hooks/use-enabled-modules';

export function useAutoPartsFields(): boolean {
  return useEnabledModules().isEnabled('automotive_catalog');
}
