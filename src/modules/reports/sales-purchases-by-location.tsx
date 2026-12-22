/**
 * Sales & purchases by location (2026-12-22): one report, a Sales | Purchases
 * switch, grouped by country, region, area or city. Pressing a row opens
 * what is inside it (country → region → area → the customers).
 *
 * The figures are Sales by customer / Purchases by supplier, regrouped by the
 * contact's address (src/lib/location-report.ts), so the totals always match.
 */
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { getAdapter } from '@/data';
import { useAuthStore } from '@/store/auth';
import { usePeriodPicker } from '@/hooks/use-period-picker';
import { PeriodPicker } from '@/ui/period-picker';
import { ReportActions } from '@/ui/report-actions';
import { Tabs } from '@/ui/tabs';
import { OceanReport, ReportCard, ReportMessage, ReportTable, exportFromColumns, money as fmt, Num, ltr, type ReportColumn } from '@/components/ocean-report';
import {
  DRILL, WALK_IN, countryName, groupByLocation, regionWord,
  type LocationInput, type LocationLevel, type LocationPath, type LocationRow,
} from '@/lib/location-report';
import { moneyDp } from '@/lib/money';

type View = 'sales' | 'purchases';
const LEVELS: Exclude<LocationLevel, 'contact'>[] = ['country', 'region', 'area', 'city'];

export default function SalesPurchasesByLocationPage() {
  const { t, i18n } = useTranslation();
  const company_id = useAuthStore((s) => s.company_id);
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'purchases' ? 'purchases' : 'sales';
  const [start, setStart] = useState<Exclude<LocationLevel, 'contact'>>('country');
  const [path, setPath] = useState<LocationPath>([]);
  const { preset, from, to, setPreset, setCustomRange } = usePeriodPicker('stockbolt.report.by-location.period', 'this_month');

  const figures = useQuery({
    queryKey: ['by_location', view, company_id, from, to],
    enabled: !!company_id,
    queryFn: async (): Promise<LocationInput[]> => {
      const r = getAdapter().reports;
      if (view === 'sales') {
        return (await r.getSalesByCustomer(company_id!, from, to)).map((x) => ({
          contact_id: x.contact_id, contact_name: x.contact_name, docs: x.invoice_count, net: x.net_sales, profit: x.gross_profit,
        }));
      }
      return (await r.getPurchasesBySupplier(company_id!, from, to)).map((x) => ({
        contact_id: x.contact_id, contact_name: x.contact_name, docs: x.bill_count, net: x.net_purchases,
      }));
    },
  });
  const places = useQuery({
    queryKey: ['contact_places', company_id],
    enabled: !!company_id,
    queryFn: () => getAdapter().geography.contactPlaces(company_id!),
  });
  const placeMap = useMemo(() => new Map((places.data ?? []).map((p) => [p.id, p])), [places.data]);

  // A "no address" row opens straight onto its contacts: the levels below it are empty too.
  const last = path[path.length - 1];
  const level: LocationLevel = !last ? start : last.key === '' ? 'contact' : DRILL[last.level as Exclude<LocationLevel, 'contact'>];
  const rows = useMemo(
    () => groupByLocation(figures.data ?? [], placeMap, level, path),
    [figures.data, placeMap, level, path],
  );
  const loading = figures.isFetching || places.isFetching;
  const sales = view === 'sales';

  // The words for each level, as the screen says them.
  const country = path.find((p) => p.level === 'country')?.key ?? null;
  const levelWord = (l: LocationLevel, c: string | null = country) =>
    l === 'country' ? t('loc.country') : l === 'region' ? regionWord(t, c) : l === 'area' ? t('loc.area')
      : l === 'city' ? t('loc.city') : sales ? t('loc.customer') : t('loc.supplier');
  const name = (r: LocationRow, l: LocationLevel = level): string => {
    if (r.key === WALK_IN) return t('loc.walk_in');
    if (r.key === '') return t('loc.no_address', { what: levelWord(l, r.country).toLowerCase() });
    return l === 'country' ? countryName(r.key, i18n.language) : r.label;
  };
  // Where a row sits, when the list mixes countries (grouped by region, area or city).
  const where = (r: LocationRow) =>
    level !== 'country' && level !== 'contact' && !country && r.country && r.key ? countryName(r.country, i18n.language) : '';

  const open = (r: LocationRow) => {
    if (level === 'contact' || r.key === WALK_IN) return;
    setPath([...path, { level, key: r.key }]);
  };
  const crumbName = (i: number) => {
    const p = path[i]!;
    const sub = groupByLocation(figures.data ?? [], placeMap, p.level, path.slice(0, i));
    const hit = sub.find((r) => r.key === p.key);
    return hit ? name(hit, p.level) : '';
  };

  const total = rows.reduce((s, r) => s + r.net, 0);
  const profit = rows.reduce((s, r) => s + r.profit, 0);
  const contacts = rows.reduce((s, r) => s + r.contacts, 0);
  const missing = rows.find((r) => r.key === '');
  const largest = rows.find((r) => r.key !== '' && r.key !== WALK_IN);

  const columns: ReportColumn<LocationRow>[] = [
    {
      key: 'place', header: levelWord(level), cls: 'strong',
      cell: (r) => (
        <span>
          {name(r)}
          {where(r) && <span className="ms-2 text-xs font-normal text-ink-tertiary">{where(r)}</span>}
        </span>
      ),
      exp: (r) => (where(r) ? `${name(r)} (${where(r)})` : name(r)),
    },
    { key: 'docs', header: t('loc.docs'), num: true, cls: 'muted', hideSm: true, cell: (r) => r.docs, exp: (r) => r.docs },
    ...(level === 'contact' ? [] : [{
      key: 'contacts', header: sales ? t('loc.customers') : t('loc.suppliers'), num: true, cls: 'muted', hideSm: true,
      cell: (r: LocationRow) => (r.key === WALK_IN ? '—' : r.contacts), exp: (r: LocationRow) => r.contacts,
    }]),
    {
      key: 'net', header: sales ? t('reports.net_sales') : t('reports.net_purchases'), num: true, cls: 'strong',
      cell: (r) => fmt(r.net), foot: fmt(total), exp: (r) => r.net.toFixed(moneyDp()),
    },
    { key: 'share', header: t('loc.share'), num: true, cls: 'muted', cell: (r) => `${r.share.toFixed(1)}%`, exp: (r) => r.share.toFixed(1) },
    ...(sales ? [{
      key: 'gp', header: t('reports.gross_profit'), num: true, cls: (r: LocationRow) => (r.profit < 0 ? 'is-down' : 'is-up'),
      cell: (r: LocationRow) => fmt(r.profit), foot: fmt(profit), exp: (r: LocationRow) => r.profit.toFixed(moneyDp()),
    }] : []),
  ];
  const xl = exportFromColumns(columns, rows);

  return (
    <OceanReport
      testid="by-location-ocean"
      title={t('loc.title')}
      subtitle={t('rptOcean.range', { from: ltr(from), to: ltr(to) })}
      controls={<>
        {path.length === 0 && (
          <select
            value={start} onChange={(e) => setStart(e.target.value as typeof start)}
            className="sb-rpt-select" title={t('loc.group_by')} aria-label={t('loc.group_by')}
          >
            {LEVELS.map((l) => <option key={l} value={l}>{t('loc.group_by')}: {levelWord(l, null)}</option>)}
          </select>
        )}
        <PeriodPicker mode="range" preset={preset} from={from} to={to} onPresetChange={setPreset} onCustomRange={setCustomRange} />
        <ReportActions rows={xl.rows} headers={xl.headers} filename={`${view}-by-location-${from}_${to}`} disabled={rows.length === 0} />
      </>}
    >
      <Tabs
        value={view}
        onChange={(v) => { setParams(v === 'purchases' ? { view: 'purchases' } : {}, { replace: true }); setPath([]); }}
        items={[{ value: 'sales', label: t('loc.sales') }, { value: 'purchases', label: t('loc.purchases') }]}
        className="mb-3"
      />
      {path.length > 0 && (
        <nav className="mb-3 flex flex-wrap items-center gap-1.5 text-sm" aria-label={t('loc.all')}>
          <button type="button" className="font-medium text-brand-600 hover:underline" onClick={() => setPath([])}>{t('loc.all')}</button>
          {path.map((_, i) => (
            <span key={i} className="inline-flex items-center gap-1.5">
              <span aria-hidden className="text-ink-tertiary">›</span>
              {i === path.length - 1
                ? <span className="font-medium text-ink-primary">{crumbName(i)}</span>
                : <button type="button" className="font-medium text-brand-600 hover:underline" onClick={() => setPath(path.slice(0, i + 1))}>{crumbName(i)}</button>}
            </span>
          ))}
        </nav>
      )}
      <ReportCard
        figures={rows.length > 0 ? [
          { label: sales ? t('reports.net_sales') : t('reports.net_purchases'), value: <Num>{fmt(total)}</Num>, tone: 'brand' },
          { label: sales ? t('loc.customers') : t('loc.suppliers'), value: <Num>{contacts}</Num> },
          ...(level === 'contact' ? [] : [{ label: t('loc.locations'), value: <Num>{rows.filter((r) => r.key && r.key !== WALK_IN).length}</Num> }]),
          ...(largest && level !== 'contact' ? [{ label: t('loc.top'), value: <span>{name(largest)} · <Num>{`${largest.share.toFixed(0)}%`}</Num></span> }] : []),
        ] : undefined}
      >
        {rows.length === 0
          ? <ReportMessage>{loading ? t('common.loading') : t('reports.no_data')}</ReportMessage>
          : <ReportTable
              columns={columns} rows={rows} rowKey={(r) => r.key || 'none'} footLabel={t('rptOcean.total')} minWidth={520}
              onRowClick={level === 'contact' ? undefined : open}
            />}
      </ReportCard>
      <div className="mt-3 space-y-2 text-xs text-ink-tertiary" data-print-hide>
        {level !== 'contact' && rows.length > 1 && <p>{t('loc.open_hint')}</p>}
        {missing && level !== 'contact' && (
          <p className="text-ink-secondary">
            {t('loc.no_address_hint', { what: levelWord(level).toLowerCase(), region: regionWord(t, country) })}{' '}
            <Link className="font-medium text-brand-600 hover:underline" to={sales ? '/contacts/customers' : '/contacts/suppliers'}>{t('loc.open_contacts')}</Link>
          </p>
        )}
        <p>{t('loc.current_note')}</p>
      </div>
    </OceanReport>
  );
}
