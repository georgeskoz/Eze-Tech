'use client';
import type { AdminAccounting } from '@eze/client';
import { formatPrice, i18n, locale, t } from '@eze/client';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { downloadCsv, Icon, PageHead, Stat, Tabs } from '@/lib/ui';

type PeriodKey = 'month' | 'last_month' | 'quarter' | 'year' | 'last_year';
const PERIODS: { value: PeriodKey; label: string }[] = [
  { value: 'month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'quarter', label: 'This quarter' },
  { value: 'year', label: 'This year' },
  { value: 'last_year', label: 'Last year' },
];

/** First day included, last day not, in the browser's time zone. */
function range(p: PeriodKey): [Date, Date] {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  if (p === 'month') return [new Date(y, m, 1), new Date(y, m + 1, 1)];
  if (p === 'last_month') return [new Date(y, m - 1, 1), new Date(y, m, 1)];
  if (p === 'quarter') return [new Date(y, m - (m % 3), 1), new Date(y, m - (m % 3) + 3, 1)];
  if (p === 'year') return [new Date(y, 0, 1), new Date(y + 1, 0, 1)];
  return [new Date(y - 1, 0, 1), new Date(y, 0, 1)];
}

const TAX_FR: Record<string, string> = { GST: 'TPS', HST: 'TVH', QST: 'TVQ', PST: 'TVP' };
const taxName = (n: string) => (i18n.get() === 'fr' ? TAX_FR[n] ?? n : n);
const monthName = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });

/** The books: sales, refunds, sales tax to remit and who keeps what, from the invoices and refunds of a period. */
export default function Accounting() {
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [data, setData] = useState<AdminAccounting | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [from, to] = useMemo(() => range(period), [period]);

  useEffect(() => {
    let live = true;
    api.admin.accounting(from, to)
      .then((d) => { if (live) { setData(d); setError(null); } })
      .catch((e: Error) => { if (live) { setData(null); setError(e.message); } });
    return () => { live = false; };
  }, [from, to]);

  async function exportCsv() {
    setBusy(true);
    try {
      const lines = await api.admin.ledger(from, to);
      const dollars = (c: number) => (c / 100).toFixed(2);
      const names = [...new Set(lines.flatMap((l) => l.tax_lines.map((x) => x.name)))].sort();
      downloadCsv(`eze-tech-accounting-${from.toLocaleDateString('en-CA')}`, [
        [t('Date'), t('Type'), t('Invoice'), t('Billed to'), t('Province or state'), t('Currency'), t('Before tax'), ...names.map(taxName), t('Tax'), t('Total'), t('Technician'), t('Technician share'), t('Eze-Tech share'), t('Paid by the customer')],
        // Amounts are numbers, not text, so that refunds (negative) still add up in the spreadsheet.
        ...lines.map((l) => [
          new Date(l.at).toLocaleDateString('en-CA'), l.kind === 'sale' ? t('Sale') : t('Refund'), l.number, l.billed_to, [l.region, l.country].filter(Boolean).join(', '), l.currency.toUpperCase(),
          Number(dollars(l.subtotal_cents)),
          ...names.map((n) => Number(dollars(Math.round(l.tax_lines.filter((x) => x.name === n).reduce((a, x) => a + x.amount_cents, 0) * l.factor)))),
          Number(dollars(l.tax_cents)), Number(dollars(l.total_cents)), l.technician_name, Number(dollars(l.technician_cents)), Number(dollars(l.platform_cents)),
          l.invoice_status === 'paid' ? t('Yes') : t('No'),
        ]),
      ]);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <PageHead title={t('Accounting')} sub={t('{from} to {to}', { from: from.toLocaleDateString(locale(), { dateStyle: 'long' }), to: new Date(to.getTime() - 1).toLocaleDateString(locale(), { dateStyle: 'long' }) })}>
        <button className="ghost" disabled={busy || !data?.totals.length} onClick={exportCsv}><Icon name="upload" size={19} />{t('Export for the accountant')}</button>
      </PageHead>
      <Tabs value={period} onChange={(p) => { setData(null); setPeriod(p); }} options={PERIODS.map((p) => ({ value: p.value, text: t(p.label) }))} />
      {error && <p className="error">{error}</p>}
      {data?.totals.length === 0 && <section className="card"><p className="muted">{t('No sales or refunds in this period.')}</p></section>}
      {data?.totals.map((x) => {
        const m = (c: number) => formatPrice(c, x.currency);
        const months = data.months.filter((r) => r.currency === x.currency);
        const taxes = data.taxes.filter((r) => r.currency === x.currency);
        return (
          <Fragment key={x.currency}>
            {data.totals.length > 1 && <h2>{x.currency.toUpperCase()}</h2>}
            <div className="stats">
              <Stat label={t('Sales')} value={m(x.sales_cents)} note={t('{n} invoices, before tax', { n: x.invoices })} />
              <Stat label={t('Refunds')} value={m(x.refunds_cents)} note={t('Before tax')} />
              <Stat label={t('Tax to send')} value={m(x.tax_cents)} note={t('To send to the governments')} />
              <Stat label={t('Technicians')} value={m(x.technician_cents)} note={t('Their share, after refunds')} />
              <Stat label="Eze-Tech" value={m(x.platform_cents)} note={t('Our share, after refunds')} />
            </div>
            {x.unpaid_cents > 0 && <div className="warn"><Icon name="warning" /><div>{t('{amount} of these sales (tax included) has not been charged to the customers yet.', { amount: m(x.unpaid_cents) })}</div></div>}
            <section className="card">
              <h2>{t('Month by month')}</h2>
              <div className="scroll">
                <table>
                  <thead><tr><th>{t('Month')}</th><th className="num">{t('Sales')}</th><th className="num">{t('Refunds')}</th><th className="num">{t('Tax')}</th><th className="num">{t('Technicians')}</th><th className="num">Eze-Tech</th></tr></thead>
                  <tbody>
                    {months.map((r) => (
                      <tr key={r.month}><td><strong>{monthName(r.month)}</strong></td><td className="num">{m(r.sales_cents)}</td><td className="num">{m(r.refunds_cents)}</td><td className="num">{m(r.tax_cents)}</td><td className="num">{m(r.technician_cents)}</td><td className="num"><strong>{m(r.platform_cents)}</strong></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="card">
              <h2>{t('Sales tax, after refunds')}</h2>
              <div className="scroll">
                <table>
                  <thead><tr><th>{t('Tax')}</th><th>{t('Province or state')}</th><th className="num">{t('Rate')}</th><th className="num">{t('Taxed sales')}</th><th className="num">{t('Tax to send')}</th></tr></thead>
                  <tbody>
                    {taxes.map((r) => (
                      <tr key={`${r.name}${r.region}${r.country}${r.rate}`}><td><strong>{taxName(r.name)}</strong></td><td>{[r.region, r.country].filter(Boolean).join(', ') || '—'}</td><td className="num">{new Intl.NumberFormat(locale(), { maximumFractionDigits: 3 }).format(r.rate)}%</td><td className="num">{m(r.taxable_cents)}</td><td className="num"><strong>{m(r.tax_cents)}</strong></td></tr>
                    ))}
                    {taxes.length === 0 && <tr><td colSpan={5} className="muted">{t('No tax in this period.')}</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          </Fragment>
        );
      })}
      <p className="muted small">{t("Stripe's card fees and your other expenses are not included. Have your accountant confirm the amounts before you file.")}</p>
    </main>
  );
}
