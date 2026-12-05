'use client';
import { formatPrice, locale, renderInvoiceHtml, t, type InvoiceRow } from '@eze/client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';

const INVOICE_STATUS_TEXT: Record<string, string> = { issued: 'Issued', paid: 'Paid', void: 'Void' };

type Row = InvoiceRow & { profiles: { full_name: string | null; email: string | null } | null };

/**
 * Every invoice, searchable by customer or business, with the 70/30 split. Print opens the same invoice the customer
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

  return (
    <main>
      <header>
        <h1><span className="brand" />{t('Invoices')}</h1>
        <Link href="/" style={{ marginRight: 90 }}>{t('Back to dashboard')}</Link>
      </header>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search by customer, business, email or invoice number')} style={{ flex: 1 }} />
      </div>
      <p className="muted">
        {t('{n} invoices · Sales {sales} · Tax {tax} · Technicians {techs} · Eze-Tech {eze}', {
          n: shown.length,
          sales: formatPrice(sum((r) => r.subtotal_cents), currency),
          tax: formatPrice(sum((r) => r.tax_total_cents), currency),
          techs: formatPrice(sum((r) => r.technician_payout_cents), currency),
          eze: formatPrice(sum((r) => r.platform_fee_cents), currency),
        })}
        {new Set(shown.map((r) => r.currency)).size > 1 ? ` ${t('(mixed currencies: filter by customer for exact totals)')}` : ''}
      </p>
      <table>
        <thead>
          <tr><th>{t('Number')}</th><th>{t('Date')}</th><th>{t('Billed to')}</th><th>{t('Subtotal')}</th><th>{t('Tax')}</th><th>{t('Total')}</th><th>{t('Tech 70%')}</th><th>{t('Eze-Tech 30%')}</th><th>{t('Status')}</th><th /></tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id}>
              <td>{r.number}</td>
              <td>{new Date(r.issued_at).toLocaleDateString(locale())}</td>
              <td>{r.bill_to.name}{r.bill_to.contact ? <span className="muted"> · {r.bill_to.contact}</span> : null}</td>
              <td>{formatPrice(r.subtotal_cents, r.currency)}</td>
              <td>{formatPrice(r.tax_total_cents, r.currency)}</td>
              <td><strong>{formatPrice(r.total_cents, r.currency)}</strong></td>
              <td>{formatPrice(r.technician_payout_cents, r.currency)}</td>
              <td>{formatPrice(r.platform_fee_cents, r.currency)}</td>
              <td><span className="pill">{t(INVOICE_STATUS_TEXT[r.status] ?? r.status)}</span></td>
              <td><button onClick={() => print(r)}>{t('Print')}</button></td>
            </tr>
          ))}
          {shown.length === 0 && <tr><td colSpan={10} className="muted">{t('No invoices yet.')}</td></tr>}
        </tbody>
      </table>
    </main>
  );
}
