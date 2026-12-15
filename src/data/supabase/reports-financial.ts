/** Profit and loss, balance sheet, cash flow and bank reports. */
import { moneyEpsilon } from '@/lib/money';
import { fetchAllPages } from '@/lib/paging';
import type {
  BalanceSheet, BalanceSheetLine, BankReconLine, CashFlowSection, CashFlowStatement,
  DailyCashLine, DataAdapter, ProfitAndLoss, ProfitAndLossLine, ProjectProfitabilityRow,
} from '../adapter';
import type { AdapterContext } from './context';
import { assertNoError } from './shared';

export function financialReports(ctx: AdapterContext): Pick<DataAdapter['reports'],
  'getProfitAndLoss' | 'getBalanceSheet' | 'getCashFlow' | 'dailyCash' | 'bankRecon' | 'projectProfitability'> {
  const { client, rpcAny } = ctx;
  return {
    async getProfitAndLoss(company_id, from, to): Promise<ProfitAndLoss> {
      // Note: chart_of_accounts.type uses values 'asset','liability','equity','income','expense'
      // (per the CHECK constraint). Earlier code mistakenly read account_type/'revenue';
      // fixed here to use real column names.
      // AC-1.0: exclude year-end-close JE legs. The close entry (dated at the
      // fiscal year-end) debits/credits income & expense accounts to zero them
      // into Retained Earnings; if it were counted, a closed year's P&L — whose
      // range spans the year-end — would net to ~zero. (The Balance Sheet must
      // INCLUDE the close JE, since it moves earnings into equity, so the
      // exclusion lives here in the P&L, not in the shared GL fetch.)
      type PlRow = {
        account_code: string; debit: number; credit: number;
        chart_of_accounts: unknown; journal_entries: unknown;
      };
      const data = await fetchAllPages<PlRow>(
        'reports.getProfitAndLoss',
        (f, t) => client
          .from('general_ledger')
          .select('account_code, debit, credit, chart_of_accounts!inner(name, type, sub_type), journal_entries(source_type)')
          .eq('company_id', company_id)
          .gte('date', from)
          .lte('date', to)
          .range(f, t),
        assertNoError,
      );

      const byCode: Record<string, { name: string; type: string; sub_type: string | null; debit: number; credit: number }> = {};
      for (const row of data ?? []) {
        // AC-1.0: skip year-end-close JE legs (see the select comment above).
        const je = row.journal_entries as unknown as { source_type: string } | null;
        if (je?.source_type === 'year_end_close') continue;
        const coa = row.chart_of_accounts as unknown as { name: string; type: string; sub_type: string | null };
        if (!['income', 'expense'].includes(coa.type)) continue;
        if (!byCode[row.account_code]) {
          byCode[row.account_code] = { name: coa.name, type: coa.type, sub_type: coa.sub_type, debit: 0, credit: 0 };
        }
        byCode[row.account_code].debit += Number(row.debit);
        byCode[row.account_code].credit += Number(row.credit);
      }

      const lines: ProfitAndLossLine[] = Object.entries(byCode).map(([code, v]) => ({
        account_code: code,
        account_name: v.name,
        account_type: v.type,
        sub_type: v.sub_type,
        // Income: credit balance is positive. Expense: debit balance is positive.
        amount: v.type === 'income' ? v.credit - v.debit : v.debit - v.credit,
      }));

      // Direct income (Sales) ↔ above Gross Profit. NULL sub_type defaults to direct
      // (so legacy rows still appear in the Sales section rather than disappearing).
      const isDirect = (l: ProfitAndLossLine) => l.sub_type !== 'indirect';

      const revenue   = lines.filter(l => l.account_type === 'income'  &&  isDirect(l)).reduce((s, l) => s + l.amount, 0);
      const cogs      = lines.filter(l => l.account_type === 'expense' &&  isDirect(l)).reduce((s, l) => s + l.amount, 0);
      const otherInc  = lines.filter(l => l.account_type === 'income'  && !isDirect(l)).reduce((s, l) => s + l.amount, 0);
      const opex      = lines.filter(l => l.account_type === 'expense' && !isDirect(l)).reduce((s, l) => s + l.amount, 0);

      const grossProfit = revenue - cogs;
      const netProfit   = grossProfit + otherInc - opex;

      return {
        period_start: from,
        period_end: to,
        revenue,
        cogs,
        gross_profit: grossProfit,
        other_income: otherInc,
        operating_expenses: opex,
        net_profit: netProfit,
        lines,
      };
    },

    async getBalanceSheet(company_id, as_of_date): Promise<BalanceSheet> {
      // Pull ALL GL rows up to as_of_date (asset, liability, equity, income,
      // expense). Income and expense get folded into a synthetic equity line
      // below ("Current Period Earnings") so the accounting identity
      //   Assets = Liabilities + Equity
      // holds — without that fold the BS never balances during an open period.
      // The most dangerous of the three: income and expense fold into a
      // synthetic equity line, so a truncated Balance Sheet still BALANCES
      // while every figure on it is short.
      type BsRow = {
        account_code: string; debit: number; credit: number;
        chart_of_accounts: unknown;
      };
      const data = await fetchAllPages<BsRow>(
        'reports.getBalanceSheet',
        (f, t) => client
          .from('general_ledger')
          .select('account_code, debit, credit, chart_of_accounts!inner(name, type, sub_type)')
          .eq('company_id', company_id)
          .lte('date', as_of_date)
          .range(f, t),
        assertNoError,
      );

      const byCode: Record<string, { name: string; type: string; sub_type: string | null; debit: number; credit: number }> = {};
      // Net income running total (Revenue − Expenses) over the period
      // from fiscal start to as_of_date. Year-end close JEs zero out the
      // income/expense accounts and push into retained earnings, so this
      // sum naturally tracks the un-closed period's earnings only.
      let incomeMinusExpense = 0;
      for (const row of data ?? []) {
        const coa = row.chart_of_accounts as unknown as { name: string; type: string; sub_type: string | null };
        const debit  = Number(row.debit);
        const credit = Number(row.credit);

        if (coa.type === 'income') {
          // Revenue: natural credit balance. Add (credit − debit) to net income.
          incomeMinusExpense += credit - debit;
          continue;
        }
        if (coa.type === 'expense') {
          // Expense: natural debit balance. Subtract (debit − credit) from net income.
          incomeMinusExpense -= debit - credit;
          continue;
        }
        if (!['asset', 'liability', 'equity'].includes(coa.type)) continue;

        if (!byCode[row.account_code]) {
          byCode[row.account_code] = { name: coa.name, type: coa.type, sub_type: coa.sub_type, debit: 0, credit: 0 };
        }
        byCode[row.account_code].debit  += debit;
        byCode[row.account_code].credit += credit;
      }

      const lines: BalanceSheetLine[] = Object.entries(byCode).map(([code, v]) => ({
        account_code: code,
        account_name: v.name,
        account_type: v.type,
        sub_type: v.sub_type,
        // Asset: debit balance positive. Liability/Equity: credit balance positive.
        balance: v.type === 'asset' ? v.debit - v.credit : v.credit - v.debit,
      }));

      // Synthetic equity line — the period's net income. Without this the
      // BS never balances mid-period. After year-end close this naturally
      // becomes zero (income/expense accounts get zeroed and the amount
      // is moved into a real retained-earnings equity account).
      if (Math.abs(incomeMinusExpense) > moneyEpsilon()) {
        lines.push({
          account_code: '__CPE__',
          account_name: 'Current Period Earnings',
          account_type: 'equity',
          sub_type: null,
          balance: incomeMinusExpense,
        });
      }

      // NULL/missing sub_type defaults: assets→'current', liabilities→'current'
      // (matches the migration backfill — legacy rows still appear in the
      // "Current" bucket rather than disappearing).
      const isCurrentAsset = (l: BalanceSheetLine) =>
        l.account_type === 'asset' && l.sub_type !== 'fixed';
      const isFixedAsset = (l: BalanceSheetLine) =>
        l.account_type === 'asset' && l.sub_type === 'fixed';
      const isCurrentLiab = (l: BalanceSheetLine) =>
        l.account_type === 'liability' && l.sub_type !== 'long_term';
      const isLongTermLiab = (l: BalanceSheetLine) =>
        l.account_type === 'liability' && l.sub_type === 'long_term';

      const currentAssets       = lines.filter(isCurrentAsset).reduce((s, l) => s + l.balance, 0);
      const fixedAssets         = lines.filter(isFixedAsset).reduce((s, l) => s + l.balance, 0);
      const currentLiabilities  = lines.filter(isCurrentLiab).reduce((s, l) => s + l.balance, 0);
      const longTermLiabilities = lines.filter(isLongTermLiab).reduce((s, l) => s + l.balance, 0);
      const totalAssets         = currentAssets + fixedAssets;
      const totalLiabilities    = currentLiabilities + longTermLiabilities;
      const totalEquity         = lines.filter(l => l.account_type === 'equity').reduce((s, l) => s + l.balance, 0);

      return {
        as_of_date,
        current_assets: currentAssets,
        fixed_assets: fixedAssets,
        total_assets: totalAssets,
        current_liabilities: currentLiabilities,
        long_term_liabilities: longTermLiabilities,
        total_liabilities: totalLiabilities,
        total_equity: totalEquity,
        working_capital: currentAssets - currentLiabilities,
        lines,
      };
    },

    async getCashFlow(company_id, from, to): Promise<CashFlowStatement> {
      // ── Indirect cash flow ──────────────────────────────────────────────
      // Start with Net Profit, add back non-cash items (depreciation), then
      // adjust for the period CHANGE in every non-cash balance-sheet account,
      // classified Operating / Investing / Financing by its CoA type.
      //
      //   Δcash = NetProfit + Σ(cash-effect of every non-cash balance-sheet
      //           account), where cash-effect = (Σcredit − Σdebit) in the
      //           period (asset↑ consumes cash → −; liability/equity↑ → +).
      //
      // CRITICAL — exclude OPENING-BALANCE entries (every source_type that
      // starts with 'opening' — opening_balance / opening_gl / opening_bank /
      // opening_stock) from the period changes in ALL three sections.
      // Opening balances set up the books with NO cash
      // movement (Dr asset / Cr Opening Balance Equity), so counting them
      // would falsely show e.g. opening Vehicles as an Investing outflow and
      // Opening Balance Equity as a Financing inflow. Their cash leg (the
      // opening balance OF cash) is folded into Opening Cash instead. This
      // matches a normal report where opening balances precede the period;
      // it only mattered because the first period spans the go-live date.
      // Read-only — no posting/GL/customer data is changed.
      const pl = await this.getProfitAndLoss(company_id, from, to);
      const netProfit = pl.net_profit;

      const prevDay = (d: string) => { const dt = new Date(d); dt.setDate(dt.getDate() - 1); return dt.toISOString().slice(0, 10); };

      // Opening-balance journal entries for this company (small set). Their
      // legs are non-cash establishment entries, excluded from the period
      // changes; their cash leg becomes part of Opening Cash.
      const obJes = await fetchAllPages<{ id: string }>(
        'reports.getCashFlow/openingJEs',
        (f, t) => client
          .from('journal_entries')
          .select('id')
          .eq('company_id', company_id)
          .like('source_type', 'opening%')
          .range(f, t),
        assertNoError,
      );
      const obSet = new Set(obJes.map((j) => j.id));

      // Actual cash (11xx, incl. cash/bank sub-accounts) up to a date.
      const cashAsOf = async (date: string) => {
        const rows = await fetchAllPages<{ debit: number; credit: number }>(
          'reports.getCashFlow/cashAsOf',
          (f, t) => client
            .from('general_ledger')
            .select('debit, credit')
            .eq('company_id', company_id)
            .like('account_code', '11%')
            .lte('date', date)
            .range(f, t),
          assertNoError,
        );
        return rows.reduce((s, r) => s + (Number(r.debit) - Number(r.credit)), 0);
      };
      const openingCashBase = await cashAsOf(prevDay(from));
      const closingCash = await cashAsOf(to);

      // Period rows — pull journal_entry_id so we can exclude opening-balance
      // entries and detect the opening-cash leg.
      const glRows = await fetchAllPages<{
        account_code: string; debit: number; credit: number; journal_entry_id: string;
      }>(
        'reports.getCashFlow/periodRows',
        (f, t) => client
          .from('general_ledger')
          .select('account_code, debit, credit, journal_entry_id')
          .eq('company_id', company_id)
          .gte('date', from).lte('date', to)
          .range(f, t),
        assertNoError,
      );

      const move = new Map<string, { dr: number; cr: number }>();
      // Opening balance OF cash that happens to be dated inside the period —
      // treat it as part of Opening Cash, not as a period flow.
      let openingCashInPeriod = 0;
      for (const r of glRows ?? []) {
        const code = (r as { account_code: string }).account_code;
        const je   = (r as { journal_entry_id: string }).journal_entry_id;
        const isOB = obSet.has(je);
        const isCash = code.startsWith('11');
        if (isOB) {
          // Opening-balance entry: only its cash leg matters, and it belongs
          // to Opening Cash. All other legs are dropped from the sections.
          if (isCash) openingCashInPeriod += (Number(r.debit) || 0) - (Number(r.credit) || 0);
          continue;
        }
        if (isCash) continue; // real cash movements are the RESULT, not a line
        const m = move.get(code) ?? { dr: 0, cr: 0 };
        m.dr += Number(r.debit)  || 0;
        m.cr += Number(r.credit) || 0;
        move.set(code, m);
      }
      const openingCash = openingCashBase + openingCashInPeriod;

      // Classify each account by its CoA type/sub_type (fallback to prefix).
      // NOTE: query directly — `this` here is the `reports` sub-object, which
      // does not expose `coa` (that lives on the adapter root).
      const { data: coaData } = await client
        .from('chart_of_accounts')
        .select('code, name, type, sub_type')
        .eq('company_id', company_id);
      const byCode = new Map((coaData ?? []).map((a) => [(a as { code: string }).code, a]));
      type Bucket = 'cash' | 'pl' | 'operating' | 'investing' | 'financing';
      const classify = (code: string): Bucket => {
        if (code.startsWith('11')) return 'cash';
        const a = byCode.get(code) as ({ type?: string; sub_type?: string; name?: string } | undefined);
        // Accumulated depreciation / amortization is a NON-CASH add-back and
        // belongs in Operating, not Investing (where the fixed asset sits).
        if (a?.name && /deprecia|amorti/i.test(a.name)) return 'operating';
        if (a?.type) {
          if (a.type === 'income' || a.type === 'expense') return 'pl';
          if (a.type === 'equity')    return 'financing';
          if (a.type === 'liability') return a.sub_type === 'long_term' ? 'financing' : 'operating';
          if (a.type === 'asset')     return a.sub_type === 'fixed' ? 'investing' : 'operating';
        }
        if (/^[456]/.test(code)) return 'pl';
        if (code.startsWith('3'))  return 'financing';
        return 'operating';
      };
      const nameOf = (code: string) => (byCode.get(code) as { name?: string } | undefined)?.name ?? code;

      const operating: CashFlowSection[] = [];
      const investing: CashFlowSection[] = [];
      const financing: CashFlowSection[] = [];

      for (const code of Array.from(move.keys()).sort((a, b) => a.localeCompare(b))) {
        const bucket = classify(code);
        if (bucket === 'cash' || bucket === 'pl') continue; // cash is the result; P&L already in netProfit
        const m = move.get(code)!;
        const cashEffect = m.cr - m.dr;            // asset↑ → −, liability/equity↑ → +
        if (Math.abs(cashEffect) < moneyEpsilon()) continue;
        const line: CashFlowSection = { label: nameOf(code), amount: cashEffect };
        if (bucket === 'investing') investing.push(line);
        else if (bucket === 'financing') financing.push(line);
        else operating.push(line);
      }

      const sum = (arr: CashFlowSection[]) => arr.reduce((s, i) => s + i.amount, 0);
      let netOperating = netProfit + sum(operating);
      const netInvesting = sum(investing);
      const netFinancing = sum(financing);
      let netIncrease = netOperating + netInvesting + netFinancing;

      // Reconciliation guard — by construction this equals the real cash
      // delta. If a P&L quirk leaves a residual, surface it as an explicit
      // line so the statement always ties out to the GL cash movement.
      const residual = (closingCash - openingCash) - netIncrease;
      if (Math.abs(residual) > 0.01) {
        operating.push({ label: 'Unclassified / other', amount: residual });
        netOperating += residual;
        netIncrease = closingCash - openingCash;
      }

      return {
        period_start: from, period_end: to,
        net_profit: netProfit,
        operating_adjustments: [],
        working_capital_changes: operating,
        net_operating: netOperating,
        investing_activities: investing,
        net_investing: netInvesting,
        financing_activities: financing,
        net_financing: netFinancing,
        net_increase: netIncrease,
        opening_cash: openingCash,
        closing_cash: closingCash,
      };
    },


    // Phase 8 — Daily Cash Report
    async dailyCash(company_id, date): Promise<DailyCashLine[]> {
      const { data, error } = await client.rpc('get_daily_cash_report', {
        p_company_id: company_id,
        p_date: date,
      });
      assertNoError(error, 'reports.dailyCash');
      return (data ?? []) as DailyCashLine[];
    },


    // Phase 8 — Bank Reconciliation
    async bankRecon(company_id, account_id, date_from, date_to): Promise<BankReconLine[]> {
      const { data, error } = await client.rpc('get_bank_recon', {
        p_company_id: company_id,
        p_account_id: account_id,
        p_date_from: date_from,
        p_date_to: date_to,
      });
      assertNoError(error, 'reports.bankRecon');
      return (data ?? []) as BankReconLine[];
    },


    // phase108 — project profitability. Aggregated in the database: the
    // result is one row per job, so this never approaches the PostgREST
    // 1000-row cap that a client-side aggregation over GL rows would.
    async projectProfitability(company_id, from, to): Promise<ProjectProfitabilityRow[]> {
      // Through rpcAny, with the RESULT
      // typed: it is cast to ProjectProfitabilityRow[], which the report page
      // is checked against.
      const { data, error } = await rpcAny('get_project_profitability', {
        p_company_id: company_id,
        p_from: from,
        p_to: to,
      });
      assertNoError(error as Error | null, 'reports.projectProfitability');
      return (data ?? []) as unknown as ProjectProfitabilityRow[];
    },
  };
}
