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
  total_cents: number;
  technician_payout_cents: number;
  platform_fee_cents: number;
  status: string;
}

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const money = (cents: number, currency: string) =>
  new Intl.NumberFormat('en-CA', { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100);

/** Printable invoice. The apps open this to print, save as PDF, email or share through the phone's share sheet. */
export function renderInvoiceHtml(inv: InvoiceRow): string {
  const m = (c: number) => esc(money(c, inv.currency));
  const issued = new Date(inv.issued_at).toISOString().slice(0, 10);
  const billTo = [inv.bill_to.name, inv.bill_to.contact && `Attn: ${inv.bill_to.contact}`, inv.bill_to.address, inv.bill_to.email, inv.bill_to.phone,
    inv.bill_to.gst_number && `GST/HST: ${inv.bill_to.gst_number}`, inv.bill_to.qst_number && `QST: ${inv.bill_to.qst_number}`]
    .filter(Boolean).map(esc).join('<br>');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Invoice ${esc(inv.number)}</title>
<style>
  body { font-family: -apple-system, system-ui, sans-serif; color: #1c1c1e; max-width: 720px; margin: 24px auto; padding: 0 16px; }
  .top { display: flex; justify-content: space-between; border-bottom: 4px solid #efce2d; padding-bottom: 12px; }
  h1 { margin: 0; font-size: 26px; } .muted { color: #6b7280; } table { width: 100%; border-collapse: collapse; margin-top: 20px; }
  th, td { text-align: left; padding: 8px 4px; border-bottom: 1px solid #eee; } td.r, th.r { text-align: right; }
  .total td { font-weight: 700; font-size: 18px; border-bottom: 0; } .cols { display: flex; gap: 32px; margin-top: 20px; }
  .paid { color: #4b9745; font-weight: 700; } @media print { body { margin: 0; } }
</style></head><body>
<div class="top"><div><h1>Invoice</h1><div class="muted">${esc(inv.number)} · ${esc(issued)}</div></div>
<div style="text-align:right"><strong>${esc(inv.seller.name)}</strong><br>${esc(inv.seller.address ?? '')}<br>${esc(inv.seller.email ?? '')}</div></div>
<div class="cols"><div><div class="muted">Bill to</div>${billTo}</div></div>
<table><thead><tr><th>Description</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Amount</th></tr></thead><tbody>
${inv.lines.map((l) => `<tr><td>${esc(l.description)}</td><td class="r">${esc(l.quantity)}</td><td class="r">${m(l.unit_price_cents)}</td><td class="r">${m(l.amount_cents)}</td></tr>`).join('')}
<tr><td colspan="3" class="r">Subtotal</td><td class="r">${m(inv.subtotal_cents)}</td></tr>
${inv.tax_lines.map((t) => `<tr><td colspan="3" class="r">${esc(t.name)} (${esc(Number(t.rate))}%)${t.registration_number ? ` <span class="muted">#${esc(t.registration_number)}</span>` : ''}</td><td class="r">${m(t.amount_cents)}</td></tr>`).join('')}
<tr class="total"><td colspan="3" class="r">Total (${esc(inv.currency.toUpperCase())})</td><td class="r">${m(inv.total_cents)}</td></tr>
</tbody></table>
<p class="${inv.status === 'paid' ? 'paid' : 'muted'}">${inv.status === 'paid' ? 'Paid by card' : 'Payable by card in the Eze Tech app'}. Technicians never accept cash.</p>
</body></html>`;
}

