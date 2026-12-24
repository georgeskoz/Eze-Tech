import { i18n, type Lang } from './i18n.js';
/** Invoice shape and printable HTML, shared by the API, the apps (print / share / email) and the admin portal. */
export interface InvoiceRow {
  id: string;
  number: string;
  job_id: string;
  customer_id: string;
  organization_id: string | null;
  technician_id: string | null;
  issued_at: Date | string;
  currency: string;
  seller: { name: string; address?: string | null; email?: string | null };
  bill_to: { name?: string; contact?: string; email?: string; phone?: string; address?: string; gst_number?: string; qst_number?: string };
  lines: { description: string; quantity: number; unit_price_cents: number; amount_cents: number }[];
  subtotal_cents: number;
  tax_lines: { name: string; rate: number; amount_cents: number; registration_number?: string | null }[];
  tax_total_cents: number;
  /** Packages: the courier's tip, added after tax. */
  tip_cents?: number;
  total_cents: number;
  technician_payout_cents: number;
  platform_fee_cents: number;
  status: string;
}

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const money = (cents: number, currency: string, lang: Lang) =>
  new Intl.NumberFormat(lang === 'fr' ? 'fr-CA' : 'en-CA', { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100);

const LABELS = {
  en: { invoice: 'Invoice', billTo: 'Bill to', attn: 'Attn', description: 'Description', qty: 'Qty', price: 'Price', amount: 'Amount',
        subtotal: 'Subtotal', tip: 'Courier tip', total: 'Total', paid: 'Paid by card', payable: 'Payable by card in the Eze Tech app', noCash: 'Technicians never accept cash.' },
  fr: { invoice: 'Facture', billTo: 'Facturer à', attn: 'À l’attention de', description: 'Description', qty: 'Qté', price: 'Prix', amount: 'Montant',
        subtotal: 'Sous-total', tip: 'Pourboire du livreur', total: 'Total', paid: 'Payé par carte', payable: 'Payable par carte dans l’appli Eze Tech', noCash: 'Les techniciens n’acceptent jamais d’argent comptant.' },
} as const;
/** Canadian sales tax names in French. */
const TAX_FR: Record<string, string> = { GST: 'TPS', HST: 'TVH', QST: 'TVQ', PST: 'TVP' };

/** Printable invoice. The apps open this to print, save as PDF, email or share through the phone's share sheet. */
export function renderInvoiceHtml(inv: InvoiceRow, lang: Lang = i18n.get()): string {
  const L = LABELS[lang];
  const tax = (name: string) => (lang === 'fr' ? (TAX_FR[name] ?? name) : name);
  const m = (c: number) => esc(money(c, inv.currency, lang));
  const issued = new Date(inv.issued_at).toISOString().slice(0, 10);
  const billTo = [inv.bill_to.name, inv.bill_to.contact && `${L.attn}: ${inv.bill_to.contact}`, inv.bill_to.address, inv.bill_to.email, inv.bill_to.phone,
    inv.bill_to.gst_number && `${tax('GST')}/${tax('HST')}: ${inv.bill_to.gst_number}`, inv.bill_to.qst_number && `${tax('QST')}: ${inv.bill_to.qst_number}`]
    .filter(Boolean).map(esc).join('<br>');
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${L.invoice} ${esc(inv.number)}</title>
<style>
  body { font-family: -apple-system, system-ui, sans-serif; color: #1c1c1e; max-width: 720px; margin: 24px auto; padding: 0 16px; }
  .top { display: flex; justify-content: space-between; border-bottom: 4px solid #efce2d; padding-bottom: 12px; }
  h1 { margin: 0; font-size: 26px; } .muted { color: #6b7280; } table { width: 100%; border-collapse: collapse; margin-top: 20px; }
  th, td { text-align: left; padding: 8px 4px; border-bottom: 1px solid #eee; } td.r, th.r { text-align: right; }
  .total td { font-weight: 700; font-size: 18px; border-bottom: 0; } .cols { display: flex; gap: 32px; margin-top: 20px; }
  .paid { color: #4b9745; font-weight: 700; } @media print { body { margin: 0; } }
</style></head><body>
<div class="top"><div><h1>${L.invoice}</h1><div class="muted">${esc(inv.number)} · ${esc(issued)}</div></div>
<div style="text-align:right"><strong>${esc(inv.seller.name)}</strong><br>${esc(inv.seller.address ?? '')}<br>${esc(inv.seller.email ?? '')}</div></div>
<div class="cols"><div><div class="muted">${L.billTo}</div>${billTo}</div></div>
<table><thead><tr><th>${L.description}</th><th class="r">${L.qty}</th><th class="r">${L.price}</th><th class="r">${L.amount}</th></tr></thead><tbody>
${inv.lines.map((l) => `<tr><td>${esc(l.description)}</td><td class="r">${esc(l.quantity)}</td><td class="r">${m(l.unit_price_cents)}</td><td class="r">${m(l.amount_cents)}</td></tr>`).join('')}
<tr><td colspan="3" class="r">${L.subtotal}</td><td class="r">${m(inv.subtotal_cents)}</td></tr>
${inv.tax_lines.map((t) => `<tr><td colspan="3" class="r">${esc(tax(t.name))} (${esc(Number(t.rate))}%)${t.registration_number ? ` <span class="muted">#${esc(t.registration_number)}</span>` : ''}</td><td class="r">${m(t.amount_cents)}</td></tr>`).join('')}
${inv.tip_cents ? `<tr><td colspan="3" class="r">${L.tip}</td><td class="r">${m(inv.tip_cents)}</td></tr>` : ''}
<tr class="total"><td colspan="3" class="r">${L.total} (${esc(inv.currency.toUpperCase())})</td><td class="r">${m(inv.total_cents)}</td></tr>
</tbody></table>
<p class="${inv.status === 'paid' ? 'paid' : 'muted'}">${inv.status === 'paid' ? L.paid : L.payable}. ${L.noCash}</p>
</body></html>`;
}

