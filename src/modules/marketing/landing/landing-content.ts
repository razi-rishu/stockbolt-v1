/**
 * What the website advertises, tied to the app's own registries so the page
 * cannot drift from the product:
 *  - feature cards each name the module they describe (module-registry.ts);
 *  - industries come from INDUSTRY_FAMILIES / BUSINESS_ACTIVITIES
 *    (industry-taxonomy.ts) — no separate list is kept here.
 * Only shipped, switched-on capabilities are listed. Branch-restricted
 * access (off in production) and certified e-invoicing are deliberately
 * absent.
 */
import {
  FileText, ShoppingCart, Receipt, Boxes, Landmark, BarChart3, Users, HandCoins,
  FolderKanban, SlidersHorizontal, Store, Car, Briefcase, PartyPopper,
  UtensilsCrossed, HardHat, Cpu, Factory, Truck, type LucideIcon,
} from 'lucide-react';
import type { ModuleKey } from '@/core/global-config/module-registry';
import type { IndustryFamilyKey } from '@/core/global-config/industry-taxonomy';

/** `tone` = the app's dashboard colour for that area (data-tone in landing.css). */
export type LandingTone = 'sales' | 'buy' | 'stock' | 'cash' | 'pay' | 'violet';
export interface LandingFeature { key: string; icon: LucideIcon; module: ModuleKey | null; tone: LandingTone }

/** i18n: landing.features.<key>_title / <key>_text */
export const FEATURES: LandingFeature[] = [
  { key: 'sales',      icon: FileText,          module: 'sales', tone: 'sales' },
  { key: 'purchasing', icon: ShoppingCart,      module: 'purchasing', tone: 'buy' },
  { key: 'expenses',   icon: Receipt,           module: 'expenses', tone: 'buy' },
  { key: 'inventory',  icon: Boxes,             module: 'inventory', tone: 'stock' },
  { key: 'banking',    icon: Landmark,          module: 'banking', tone: 'cash' },
  { key: 'accounting', icon: BarChart3,         module: 'accounting', tone: 'violet' },
  { key: 'contacts',   icon: Users,             module: 'contacts', tone: 'pay' },
  { key: 'payments',   icon: HandCoins,         module: null, tone: 'cash' },   // part of sales + purchasing
  { key: 'projects',   icon: FolderKanban,      module: 'projects', tone: 'sales' },
  { key: 'config',     icon: SlidersHorizontal, module: null, tone: 'violet' },   // the Global setup itself
];

/** Further shipped modules shown as chips, named from the module registry. */
export const ALSO_MODULES: ModuleKey[] = ['pos', 'payroll', 'fixed_assets', 'amortization', 'tax_returns', 'multi_currency'];

/** The nine industry groups featured on the page; the other nine are listed as chips. */
export const FEATURED_FAMILIES: { key: IndustryFamilyKey; icon: LucideIcon }[] = [
  { key: 'trading_commerce',      icon: Store },
  { key: 'automotive',            icon: Car },
  { key: 'professional_services', icon: Briefcase },
  { key: 'events_entertainment',  icon: PartyPopper },
  { key: 'food_hospitality',      icon: UtensilsCrossed },
  { key: 'construction',          icon: HardHat },
  { key: 'technology_it',         icon: Cpu },
  { key: 'manufacturing',         icon: Factory },
  { key: 'logistics_transport',   icon: Truck },
];

/**
 * Real screenshots of today's app (black look), captured from the demo company
 * "Lumen Trading Co." on local staging. Sizes avoid layout shift.
 */
export const SHOTS = {
  dashboard:     { src: '/landing/web-dashboard.webp',      w: 1600, h: 1000 },
  dashboardDark: { src: '/landing/web-dashboard-dark.webp', w: 1600, h: 1000 },
  phone:         { src: '/landing/web-phone.webp',          w: 600,  h: 1140 },
  invoices:      { src: '/landing/web-invoices.webp',       w: 1400, h: 875 },
} as const;
