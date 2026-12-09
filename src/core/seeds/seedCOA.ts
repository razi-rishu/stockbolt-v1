import { vatApplies } from '@/core/global-config/country-packs';
import type { DataAdapter, CoaMap, CoaInsert } from '@/data/adapter';

type AccountDef = Omit<CoaInsert, 'company_id'>;

// All 39 Doc 3 accounts. Country-specific accounts are tagged.
// UAE/GCC: exclude India GST (1510, 1520, 1530, 2210, 2220, 2230), include VAT (1500, 2200)
// India: exclude UAE VAT (1500, 2200), include GST (1510–2230)
// 6100 Salaries excluded from v1 (payroll deferred per Doc 5)
const ALL_ACCOUNTS: (AccountDef & { gcc_only?: true; india_only?: true })[] = [
  // ── Assets — sub_type drives Balance Sheet placement ─────────────────────
  // 'current' = within 12 months / liquid; 'fixed' = long-lived (equipment, vehicles)
  { code: '1100', name: 'Cash in Hand',              name_ar: 'نقدية في الصندوق',        type: 'asset', sub_type: 'current' },
  { code: '1110', name: 'Bank Account (Main)',        name_ar: 'الحساب البنكي (رئيسي)',    type: 'asset', sub_type: 'current' },
  { code: '1200', name: 'Accounts Receivable',        name_ar: 'حسابات القبض',            type: 'asset', sub_type: 'current' },
  { code: '1250', name: 'PDC Receivable (Customer)',  name_ar: 'شيكات آجلة مستلمة',       type: 'asset', sub_type: 'current' },
  { code: '1260', name: 'Bounced Cheques',            name_ar: 'شيكات مرتجعة',            type: 'asset', sub_type: 'current' },
  { code: '1300', name: 'Inventory Asset',            name_ar: 'أصول المخزون',            type: 'asset', sub_type: 'current' },
  { code: '1400', name: 'Vendor Advances / Prepaid',  name_ar: 'سلف الموردين',            type: 'asset', sub_type: 'current' },
  // AC-6 — prepayments amortized over time (distinct from 1400 vendor advances)
  { code: '1410', name: 'Prepaid Expenses',           name_ar: 'مصروفات مدفوعة مقدمًا',   type: 'asset', sub_type: 'current' },
  // Payroll P1 (owner override 2026-06-13) — staff loan/advance recoveries
  { code: '1450', name: 'Employee Advances',          name_ar: 'سلف الموظفين',            type: 'asset', sub_type: 'current' },
  { code: '1500', name: 'Input VAT (Claimable)',       name_ar: 'ضريبة القيمة المضافة المدخلات', type: 'asset', sub_type: 'current', gcc_only: true },
  { code: '1510', name: 'Input CGST',                 name_ar: 'ضريبة CGST المدخلات',     type: 'asset', sub_type: 'current', india_only: true },
  { code: '1520', name: 'Input SGST',                 name_ar: 'ضريبة SGST المدخلات',     type: 'asset', sub_type: 'current', india_only: true },
  { code: '1530', name: 'Input IGST',                 name_ar: 'ضريبة IGST المدخلات',     type: 'asset', sub_type: 'current', india_only: true },
  // Fixed assets (AC-5) — long-lived; net book value = cost − accumulated depreciation.
  { code: '1710', name: 'Furniture & Fixtures',       name_ar: 'الأثاث والتجهيزات',       type: 'asset', sub_type: 'fixed' },
  { code: '1720', name: 'Office Equipment',           name_ar: 'معدات المكتب',            type: 'asset', sub_type: 'fixed' },
  { code: '1730', name: 'Motor Vehicles',             name_ar: 'المركبات',                type: 'asset', sub_type: 'fixed' },
  { code: '1740', name: 'Computer Equipment',         name_ar: 'أجهزة الكمبيوتر',         type: 'asset', sub_type: 'fixed' },
  { code: '1750', name: 'Plant & Machinery',          name_ar: 'الآلات والمعدات',         type: 'asset', sub_type: 'fixed' },
  { code: '1790', name: 'Accumulated Depreciation',   name_ar: 'مجمع الإهلاك',            type: 'asset', sub_type: 'fixed' },
  // ── Liabilities — 'current' = due within 12 months; 'long_term' = beyond ─
  { code: '2100', name: 'Accounts Payable',            name_ar: 'حسابات الدفع',            type: 'liability', sub_type: 'current' },
  // Supplier payable categories (Lite, 2026-06-14) — rent/utility vendors
  // post here instead of 2100 via their payable_account_code mapping.
  { code: '2110', name: 'Rent & Lease Payable',        name_ar: 'إيجارات مستحقة الدفع',    type: 'liability', sub_type: 'current' },
  { code: '2120', name: 'Utilities Payable',           name_ar: 'مرافق مستحقة الدفع',      type: 'liability', sub_type: 'current' },
  { code: '2150', name: 'GRN Accrual',                 name_ar: 'استحقاق إيصالات البضاعة', type: 'liability', sub_type: 'current' },
  { code: '2200', name: 'Output VAT Payable',          name_ar: 'ضريبة القيمة المضافة المخرجات', type: 'liability', sub_type: 'current', gcc_only: true },
  { code: '2210', name: 'Output CGST',                 name_ar: 'ضريبة CGST المخرجات',    type: 'liability', sub_type: 'current', india_only: true },
  { code: '2220', name: 'Output SGST',                 name_ar: 'ضريبة SGST المخرجات',    type: 'liability', sub_type: 'current', india_only: true },
  { code: '2230', name: 'Output IGST',                 name_ar: 'ضريبة IGST المخرجات',    type: 'liability', sub_type: 'current', india_only: true },
  { code: '2300', name: 'Accrued Expenses',            name_ar: 'مصروفات مستحقة',         type: 'liability', sub_type: 'current' },
  // Payroll P1 (owner override 2026-06-13)
  { code: '2350', name: 'Salaries Payable',            name_ar: 'رواتب مستحقة الدفع',     type: 'liability', sub_type: 'current' },
  { code: '2360', name: 'Gratuity Accrual',            name_ar: 'مخصص مكافأة نهاية الخدمة', type: 'liability', sub_type: 'current' },
  // phase182 — social insurance owed to the funds (Doc 3 P6 / P7)
  { code: '2370', name: 'Social Insurance Payable',    name_ar: 'التأمينات الاجتماعية المستحقة', type: 'liability', sub_type: 'current' },
  { code: '2400', name: 'Customer Advances',           name_ar: 'سلف العملاء',             type: 'liability', sub_type: 'current' },
  { code: '2450', name: 'PDC Payable (Vendor)',         name_ar: 'شيكات آجلة صادرة',       type: 'liability', sub_type: 'current' },
  // AC-6 — revenue received up front, recognised over time (distinct from 2400)
  { code: '2500', name: 'Deferred Revenue',             name_ar: 'إيرادات مؤجلة',          type: 'liability', sub_type: 'current' },
  // AC-7 — India TDS withheld from vendors, owed to the government
  { code: '2320', name: 'TDS Payable',                  name_ar: 'ضريبة مستقطعة مستحقة',   type: 'liability', sub_type: 'current', india_only: true },
  // ── Equity ────────────────────────────────────────────────────────────────
  // 3010 — Phase 14.09. Contra account for the opening-balance wizard.
  // Every opening JE (AR / AP / customer credit / vendor credit) offsets
  // here so the trial balance stays in equilibrium during migration.
  // Bookkeeper clears this to 3100 Retained Earnings once migration is
  // complete and verified.
  { code: '3010', name: 'Opening Balance Equity',       name_ar: 'حقوق الملكية الافتتاحية', type: 'equity' },
  { code: '3100', name: "Retained Earnings",            name_ar: 'الأرباح المحتجزة',        type: 'equity' },
  { code: '3200', name: "Owner's Equity",               name_ar: 'حقوق المالك',             type: 'equity' },
  { code: '3300', name: "Owner's Drawings",             name_ar: 'مسحوبات المالك',          type: 'equity' },
  // ── Income ────────────────────────────────────────────────────────────────
  // sub_type='direct'   → sits ABOVE Gross Profit (i.e. Sales)
  // sub_type='indirect' → sits BELOW Gross Profit (Other Income)
  { code: '4100', name: 'Sales Revenue',               name_ar: 'إيرادات المبيعات',        type: 'income', sub_type: 'direct' },
  { code: '4150', name: 'Sales Discounts',             name_ar: 'خصومات المبيعات',         type: 'income', sub_type: 'direct' },
  { code: '4200', name: 'Other Income',                name_ar: 'إيرادات أخرى',            type: 'income', sub_type: 'indirect' },
  { code: '4250', name: 'Gain on Asset Disposal',      name_ar: 'أرباح بيع الأصول',        type: 'income', sub_type: 'indirect' },
  { code: '4300', name: 'Inventory Gain',              name_ar: 'أرباح المخزون',           type: 'income', sub_type: 'indirect' },
  { code: '4400', name: 'Foreign Exchange Gain',       name_ar: 'أرباح فروق العملة',       type: 'income', sub_type: 'indirect' },
  // ── Direct expense / COGS (sits above Gross Profit) ───────────────────────
  { code: '5100', name: 'Cost of Goods Sold',          name_ar: 'تكلفة البضاعة المباعة',   type: 'expense', sub_type: 'direct' },
  { code: '5200', name: 'Purchase Discounts Received', name_ar: 'خصومات المشتريات المكتسبة', type: 'expense', sub_type: 'direct' },
  // ── Indirect expense / Operating expenses (sits below Gross Profit) ───────
  // 6100 — Payroll P1 (owner override 2026-06-13; was v2-deferred per Doc 5)
  { code: '6100', name: 'Salaries & Benefits',         name_ar: 'الرواتب والمزايا',        type: 'expense', sub_type: 'indirect' },
  // phase182 — employer share of social insurance (Doc 3 P6)
  { code: '6110', name: 'Employer Social Insurance',   name_ar: 'حصة صاحب العمل في التأمينات', type: 'expense', sub_type: 'indirect' },
  { code: '6200', name: 'Rent & Utilities',            name_ar: 'إيجار ومرافق',            type: 'expense', sub_type: 'indirect' },
  { code: '6300', name: 'Marketing & Advertising',     name_ar: 'تسويق وإعلان',            type: 'expense', sub_type: 'indirect' },
  { code: '6400', name: 'Logistics & Shipping',        name_ar: 'لوجستيات وشحن',           type: 'expense', sub_type: 'indirect' },
  { code: '6500', name: 'General & Administrative',    name_ar: 'مصروفات عمومية وإدارية', type: 'expense', sub_type: 'indirect' },
  { code: '6600', name: 'Bank Charges',                name_ar: 'رسوم بنكية',              type: 'expense', sub_type: 'indirect' },
  { code: '6700', name: 'Inventory Loss',              name_ar: 'خسائر المخزون',           type: 'expense', sub_type: 'indirect' },
  { code: '6750', name: 'Depreciation Expense',        name_ar: 'مصروف الإهلاك',           type: 'expense', sub_type: 'indirect' },
  { code: '6800', name: 'Bad Debts Expense',           name_ar: 'مصروف الديون المعدومة',   type: 'expense', sub_type: 'indirect' },
  // Phase 12.23 — post-sale cash discount given on customer receipt.
  // Hit by confirm_payment when the sum of allocations' discount_amount > 0.
  { code: '6850', name: 'Discount Allowed',            name_ar: 'الخصومات المسموح بها',    type: 'expense', sub_type: 'indirect' },
  { code: '6900', name: 'Foreign Exchange Loss',       name_ar: 'خسائر فروق العملة',       type: 'expense', sub_type: 'indirect' },
  { code: '6910', name: 'Loss on Asset Disposal',      name_ar: 'خسائر بيع الأصول',        type: 'expense', sub_type: 'indirect' },
];

// Phase 4 decision 1: a country without VAT (Kuwait, Qatar) gets no VAT
// accounts, so there is no VAT liability or input-tax account to post to.
const VAT_ACCOUNTS = new Set(['1500', '2200']);

function getAccountsForCountry(country_code: string): AccountDef[] {
  const is_india = country_code === 'IN';
  const has_vat = vatApplies(country_code);
  return ALL_ACCOUNTS
    .filter((a) => {
      if (a.gcc_only && is_india) return false;
      if (a.india_only && !is_india) return false;
      if (!has_vat && VAT_ACCOUNTS.has(a.code)) return false;
      return true;
    })
    .map(({ gcc_only: _g, india_only: _i, ...rest }) => rest);
}

/** Global v1 Phase 3 — the chart template a country gets, as the wizard shows it. */
export interface ChartTemplateSummary {
  /** 'india_gst' for India, 'gcc_vat' for every other country. */
  key: 'india_gst' | 'gcc_vat';
  account_count: number;
  by_type: Record<'asset' | 'liability' | 'equity' | 'income' | 'expense', number>;
}

/**
 * The template seedCOA installs for `country_code`, summarised. Reads the same
 * list onboarding seeds, so the review can never disagree with what is created.
 */
export function chartTemplateFor(country_code: string): ChartTemplateSummary {
  const defs = getAccountsForCountry(country_code);
  const by_type = { asset: 0, liability: 0, equity: 0, income: 0, expense: 0 };
  for (const d of defs) by_type[d.type as keyof typeof by_type] += 1;
  return { key: country_code === 'IN' ? 'india_gst' : 'gcc_vat', account_count: defs.length, by_type };
}

/**
 * Seeds the standard chart of accounts for a newly onboarded company.
 * Per Doc 3 Part A. Returns a code→id map for use by subsequent seed functions.
 */
export async function seedCOA(
  company_id: string,
  country_code: string,
  adapter: DataAdapter,
): Promise<CoaMap> {
  const defs = getAccountsForCountry(country_code);
  const rows: CoaInsert[] = defs.map((d) => ({
    ...d,
    company_id,
    is_system: true,
    is_active: true,
  }));

  const inserted = await adapter.onboarding.insertCoaBatch(rows);
  return Object.fromEntries(inserted.map((r) => [r.code, r.id]));
}
