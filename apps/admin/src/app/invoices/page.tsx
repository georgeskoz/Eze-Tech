'use client';
import { formatPrice, locale, renderInvoiceHtml, t, type InvoiceRow } from '@eze/client';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { downloadCsv, Icon, PageHead, Pill, Search, Stat } from '@/lib/ui';

const INVOICE_STATUS_TEXT: Record<string, string> = { issued: 'Issued', paid: 'Paid', void: 'Void' };

type Row = InvoiceRow & { profiles: { full_name: string | null; email: string | null } | null };

/**
 * Every invoice, searchable by customer or business, with the technician and Eze-Tech shares. Print opens the same invoice the customer
 * receives. Only admins see all invoices (enforced by database row-level security).
 */
export default function InvoicesPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState('');

  useEffect(() => {
    supabase
      .from('invoices')
      .select('*, profiles:customer_id(full_name,email)')
      .order('issued_at', { ascending: false })
      .limit(500)
      .then(({ data }) => setRows((data as unknown as Row[]) ?? []));
  }, []);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((r) =>
      [r.number, r.bill_to.name, r.bill_to.contact, r.bill_to.email, r.profiles?.full_name, r.profiles?.email]
        .some((v) => v?.toLowerCase().includes(needle)),
    );
  }, [rows, q]);

  function print(inv: Row) {
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(renderInvoiceHtml(inv));
    w.document.close();
    w.focus();
    w.print();
  }

  const sum = (f: (r: Row) => number) => shown.reduce((a, r) => a + f(r), 0);
  const currency = shown[0]?.currency ?? 'cad';

  const mixed = new Set(shown.map((r) => r.currency)).size > 1;
  const dollars = (cents: number) => (cents / 100).toFixed(2);

  function exportCsv() {
    downloadCsv('eze-tech-invoices', [
      [t('Number'), t('Date'), t('Billed to'), t('Contact'), t('Currency'), t('Subtotal'), t('Tax'), t('Total'), t('Technician'), 'Eze-Tech', t('Status')],
      ...shown.map((r) => [r.number, new Date(r.issued_at).toLocaleDateString('en-CA'), r.bill_to.name, r.bill_to.contact, r.currency.toUpperCase(), dollars(r.subtotal_cents), dollars(r.tax_total_cents), dollars(r.total_cents), dollars(r.technician_payout_cents), dollars(r.platform_fee_cents), t(INVOICE_STATUS_TEXT[r.status] ?? r.status)]),
    ]);
  }

  return (
    <main>
      <PageHead title={t('Invoices')} sub={t('One invoice is made for each finished job')}>
        <button className="ghost" disabled={!shown.length} onClick={exportCsv}><Icon name="upload" size={19} />{t('Export CSV')}</button>
      </PageHead>
      <div className="stats">
        <Stat label={t('Sales')} value={formatPrice(sum((r) => r.subtotal_cents), currency)} note={t('{n} invoices, before tax', { n: shown.length })} />
        <Stat label={t('Tax collected')} value={formatPrice(sum((r) => r.tax_total_cents), currency)} note={t('To send to the governments')} />
        <Stat label={t('Technicians')} value={formatPrice(sum((r) => r.technician_payout_cents), currency)} note={t('Their share, before tax')} />
        <Stat label="Eze-Tech" value={formatPrice(sum((r) => r.platform_fee_cents), currency)} note={t('Our share, before tax')} />
      </div>
      {mixed && <div className="warn"><Icon name="warning" />{t('(mixed currencies: filter by customer for exact totals)')}</div>}
      <section className="card">
        <div className="row"><Search value={q} onChange={setQ} placeholder={t('Search by customer, business, email or invoice number')} /></div>
        <div className="scroll">
          <table>
            <thead>
              <tr><th>{t('Number')}</th><th>{t('Date')}</th><th>{t('Billed to')}</th><th className="num">{t('Subtotal')}</th><th className="num">{t('Tax')}</th><th className="num">{t('Total')}</th><th className="num">{t('Technician')}</th><th className="num">Eze-Tech</th><th>{t('Status')}</th><th><span className="sr">{t('Print')}</span></th></tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: 'nowrap' }}><strong>{r.number}</strong></td>
                  <td style={{ whiteSpace: 'nowrap' }}>{new Date(r.issued_at).toLocaleDateString(locale(), { dateStyle: 'medium' })}</td>
                  <td>{r.bill_to.name}{r.bill_to.contact ? <div className="muted small">{r.bill_to.contact}</div> : null}</td>
                  <td className="num">{formatPrice(r.subtotal_cents, r.currency)}</td>
                  <td className="num">{formatPrice(r.tax_total_cents, r.currency)}</td>
                  <td className="num"><strong>{formatPrice(r.total_cents, r.currency)}</strong></td>
                  <td className="num">{formatPrice(r.technician_payout_cents, r.currency)}</td>
                  <td className="num">{formatPrice(r.platform_fee_cents, r.currency)}</td>
                  <td><Pill tone={r.status === 'paid' ? 'green' : r.status === 'void' ? 'grey' : 'yellow'}>{t(INVOICE_STATUS_TEXT[r.status] ?? r.status)}</Pill></td>
                  <td className="num"><button className="ghost slim" onClick={() => print(r)}>{t('Print')}</button></td>
                </tr>
              ))}
              {shown.length === 0 && <tr><td colSpan={10} className="muted">{t('No invoices yet.')}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
