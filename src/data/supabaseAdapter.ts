/**
 * The Supabase (cloud) adapter. Each module lives in its own file under
 * ./supabase; this one only puts them together. A new table's reads and
 * writes go in the module it belongs to, never here.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import type { DataAdapter } from './adapter';
import { getSupabaseClient } from './supabase-client';
import { createAdapterContext } from './supabase/context';
import { authApi, profilesApi, usersApi, onboardingApi, apiKeysApi, billingApi, legalApi } from './supabase/account';
import { companiesApi, companyConfigurationApi, branchesApi, setupDraftsApi, inventorySettingsApi, documentSequencesApi, staffApi, teamApi, approvalsApi } from './supabase/company';
import { printTemplatesApi, documentPaymentsApi } from './supabase/printing';
import { categoriesApi, brandsApi, unitsApi, productUnitsApi, vehicleMakesApi, productsApi, priceLevelsApi } from './supabase/catalog';
import { contactsApi, geographyApi, exchangeRatesApi, salespeopleApi, projectsApi } from './supabase/contacts';
import { accountingApi, coaApi } from './supabase/ledger';
import { openingBalancesApi } from './supabase/opening-balances';
import { taxRatesApi, tdsApi } from './supabase/tax';
import { eInvoicesApi, eInvoiceProvidersApi, ewayBillsApi, zatcaApi, eInvoiceInboxApi, eInvoiceComplianceApi } from './supabase/e-invoicing';
import { fixedAssetsApi, amortizationApi } from './supabase/fixed-assets';
import { warehousesApi, stockLedgerApi, stockRepacksApi, stockTransfersApi, inventoryAdjustmentsApi, productSerialsApi } from './supabase/inventory';
import { salesQuotesApi, invoicesApi, paymentsApi } from './supabase/sales';
import { salesOrdersApi, deliveryNotesApi } from './supabase/sales-orders';
import { posApi } from './supabase/pos';
import { purchaseOrdersApi, goodsReceiptsApi, vendorBillsApi, vendorPaymentsApi } from './supabase/purchasing';
import { creditNotesApi, debitNotesApi, salesReturnsApi, purchaseReturnsApi } from './supabase/notes-and-returns';
import { expensesApi } from './supabase/expenses';
import { creditsApi } from './supabase/credits';
import { bankAccountsApi, bankTransfersApi, pdcChequesApi, bankReconciliationsApi } from './supabase/banking';
import { employeesApi, leaveApi } from './supabase/employees';
import { payrollApi } from './supabase/payroll';
import { systemHealthApi, backupApi, adminApi, supportApi, globalSearchApi } from './supabase/system';
import { financialReports } from './supabase/reports-financial';
import { balancesReports } from './supabase/reports-balances';
import { stockReports } from './supabase/reports-stock';
import { salesReports } from './supabase/reports-sales';
import { purchasingReports } from './supabase/reports-purchasing';
import { taxReports } from './supabase/reports-tax';
import { auditReports } from './supabase/reports-audit';
import { dashboardReports } from './supabase/reports-dashboard';

export function createSupabaseAdapter(
  rawClient: SupabaseClient<Database> = getSupabaseClient(),
): DataAdapter {
  const ctx = createAdapterContext(rawClient);
  return {
    apiKeys: apiKeysApi(ctx),
    billing: billingApi(ctx),
    auth: authApi(ctx),
    companies: companiesApi(ctx),
    documentPayments: documentPaymentsApi(ctx),
    printTemplates: printTemplatesApi(ctx),
    profiles: profilesApi(ctx),
    users: usersApi(ctx),
    onboarding: onboardingApi(ctx),
    productUnits: productUnitsApi(ctx),
    inventorySettings: inventorySettingsApi(ctx),
    companyConfiguration: companyConfigurationApi(ctx),
    branches: branchesApi(ctx),
    setupDrafts: setupDraftsApi(ctx),
    projects: projectsApi(ctx),
    categories: categoriesApi(ctx),
    brands: brandsApi(ctx),
    warehouses: warehousesApi(ctx),
    units: unitsApi(ctx),
    vehicleMakes: vehicleMakesApi(ctx),
    products: productsApi(ctx),
    geography: geographyApi(ctx),
    exchangeRates: exchangeRatesApi(ctx),
    contacts: contactsApi(ctx),
    accounting: accountingApi(ctx),
    stockLedger: stockLedgerApi(ctx),
    coa: coaApi(ctx),
    priceLevels: priceLevelsApi(ctx),
    taxRates: taxRatesApi(ctx),
    backup: backupApi(ctx),
    bankAccounts: bankAccountsApi(ctx),
    invoices: invoicesApi(ctx),
    credits: creditsApi(ctx),
    eInvoices: eInvoicesApi(ctx),
    fixedAssets: fixedAssetsApi(ctx),
    amortization: amortizationApi(ctx),
    tds: tdsApi(ctx),
    salesQuotes: salesQuotesApi(ctx),
    salesOrders: salesOrdersApi(ctx),
    deliveryNotes: deliveryNotesApi(ctx),
    payments: paymentsApi(ctx),
    reports: {
      ...financialReports(ctx),
      ...balancesReports(ctx),
      ...stockReports(ctx),
      ...salesReports(ctx),
      ...purchasingReports(ctx),
      ...taxReports(ctx),
      ...auditReports(ctx),
      ...dashboardReports(ctx),
    },
    purchaseOrders: purchaseOrdersApi(ctx),
    goodsReceipts: goodsReceiptsApi(ctx),
    vendorBills: vendorBillsApi(ctx),
    vendorPayments: vendorPaymentsApi(ctx),
    stockRepacks: stockRepacksApi(ctx),
    stockTransfers: stockTransfersApi(ctx),
    inventoryAdjustments: inventoryAdjustmentsApi(ctx),
    productSerials: productSerialsApi(ctx),
    pos: posApi(ctx),
    bankTransfers: bankTransfersApi(ctx),
    expenses: expensesApi(ctx),
    pdcCheques: pdcChequesApi(ctx),
    creditNotes: creditNotesApi(ctx),
    salesReturns: salesReturnsApi(ctx),
    purchaseReturns: purchaseReturnsApi(ctx),
    debitNotes: debitNotesApi(ctx),
    systemHealth: systemHealthApi(ctx),
    bankReconciliations: bankReconciliationsApi(ctx),
    admin: adminApi(ctx),
    salespeople: salespeopleApi(ctx),
    openingBalances: openingBalancesApi(ctx),
    legal: legalApi(ctx),
    support: supportApi(ctx),
    staff: staffApi(ctx),
    team: teamApi(ctx),
    approvals: approvalsApi(ctx),
    employees: employeesApi(ctx),
    leave: leaveApi(ctx),
    payroll: payrollApi(ctx),
    eInvoiceProviders: eInvoiceProvidersApi(ctx),
    ewayBills: ewayBillsApi(ctx),
    zatca: zatcaApi(ctx),
    eInvoiceInbox: eInvoiceInboxApi(ctx),
    eInvoiceCompliance: eInvoiceComplianceApi(ctx),
    globalSearch: globalSearchApi(ctx),
    documentSequences: documentSequencesApi(ctx),
  };
}
