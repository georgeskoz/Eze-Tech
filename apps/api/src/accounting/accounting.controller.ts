import { Controller, Get, Inject, Query } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { Roles } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { parse } from '../common/zod.js';
import { PaymentsService } from '../payments/payments.service.js';

const isZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
/** from (included) to (not included), in the admin's own time zone so a month starts at their midnight. */
const Period = z.object({
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
  tz: z.string().max(64).refine(isZone).default('America/Toronto'),
});

/**
 * Money pages of the admin portal: what each technician is owed or was paid, and the books (sales, refunds, sales tax,
 * technician and Eze-Tech shares). Read only. Amounts are never added across currencies.
 */
@Controller('admin')
@Roles('admin')
export class AccountingController {
  constructor(
    @Inject(SQL) private readonly sql: Sql,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
  ) {}

  /**
   * One line per finished job with a technician share. state:
   * not_charged = the customer's card hasn't been charged, so there is nothing to send yet;
   * waiting = charged, the technician hasn't finished payout setup (or it goes out within a minute);
   * failed = Stripe refused it; sent; refunded = everything went back to the customer.
   */
  private payoutLines() {
    return this.sql`
      select i.job_id, i.technician_id, i.currency, i.issued_at, j.title,
             case when p.transfer_status = 'done' then coalesce(p.transfer_amount_cents, 0) - p.transfer_reversed_cents
                  else greatest(0, i.technician_payout_cents
                         - round(i.technician_payout_cents::numeric * coalesce(p.refunded_cents, 0) / greatest(1, coalesce(p.amount_cents, 1)))::int) end as amount_cents,
             case when p.transfer_status = 'done' and p.stripe_transfer_id is not null then 'sent'
                  when p.status = 'refunded' or p.transfer_status = 'done' then 'refunded'
                  when p.status in ('captured', 'partially_refunded') and p.transfer_status = 'failed' then 'failed'
                  when p.status in ('captured', 'partially_refunded') then 'waiting'
                  else 'not_charged' end as state,
             p.transferred_at, case when p.transfer_status = 'failed' then p.last_error end as error
      from public.invoices i join public.jobs j on j.id = i.job_id left join public.payments p on p.job_id = i.job_id
      where i.technician_id is not null and i.status <> 'void'`;
  }

  @Get('payouts')
  async payouts() {
    const [technicians, jobs] = await Promise.all([
      this.sql`
        select l.technician_id, l.currency, pr.full_name as name, pr.avatar_url, t.payouts_ready, t.stripe_account_id is not null as setup_started,
               coalesce(sum(l.amount_cents) filter (where l.state = 'waiting'), 0)::int as waiting_cents,
               coalesce(sum(l.amount_cents) filter (where l.state = 'failed'), 0)::int as failed_cents,
               coalesce(sum(l.amount_cents) filter (where l.state = 'not_charged'), 0)::int as not_charged_cents,
               coalesce(sum(l.amount_cents) filter (where l.state = 'sent'), 0)::int as sent_cents,
               coalesce(sum(l.amount_cents) filter (where l.state = 'sent' and l.transferred_at > now() - interval '7 days'), 0)::int as sent_week_cents,
               count(*)::int as jobs, max(l.transferred_at) as last_sent_at
        from (${this.payoutLines()}) l join public.technicians t on t.id = l.technician_id join public.profiles pr on pr.id = t.id
        group by l.technician_id, l.currency, pr.full_name, pr.avatar_url, t.payouts_ready, t.stripe_account_id
        order by (coalesce(sum(l.amount_cents) filter (where l.state in ('waiting', 'failed')), 0)) desc, pr.full_name`,
      // Everything that isn't settled, then the latest ones.
      this.sql`
        select l.*, pr.full_name as technician_name from (${this.payoutLines()}) l left join public.profiles pr on pr.id = l.technician_id
        order by (l.state in ('failed', 'waiting')) desc, coalesce(l.transferred_at, l.issued_at) desc limit 500`,
    ]);
    return { enabled: this.payments.enabled, technicians, jobs };
  }

  /**
   * Every invoice and every refund in the period, one line each; refunds are negative and dated the day the money went
   * back. subtotal = technician_cents + platform_cents, total = subtotal + tax. All the totals below come from these lines.
   */
  private ledger(from: string, to: string) {
    return this.sql`
      select 'sale' as kind, i.issued_at as at, i.number, i.job_id, i.currency, i.bill_to ->> 'name' as billed_to, pr.full_name as technician_name,
             j.tax_country_code as country, j.tax_region_code as region, i.status as invoice_status, i.tax_lines,
             1::numeric as factor, i.subtotal_cents, i.tax_total_cents as tax_cents, i.total_cents,
             i.technician_payout_cents as technician_cents, i.platform_fee_cents as platform_cents
      from public.invoices i join public.jobs j on j.id = i.job_id left join public.profiles pr on pr.id = i.technician_id
      where i.status <> 'void' and i.issued_at >= ${from}::timestamptz and i.issued_at < ${to}::timestamptz
      union all
      select 'refund', r.refunded_at, r.number, r.job_id, r.currency, r.billed_to, r.technician_name, r.country, r.region, r.invoice_status, r.tax_lines,
             -r.part, -(r.card - r.tax), -r.tax, -r.card, -r.tech, -(r.card - r.tax - r.tech)
      from (
        select d.refunded_at, i.number, i.job_id, i.currency, i.bill_to ->> 'name' as billed_to, pr.full_name as technician_name,
               j.tax_country_code as country, j.tax_region_code as region, i.status as invoice_status, i.tax_lines,
               d.refund_card_cents as card, d.refund_card_cents::numeric / greatest(1, i.total_cents) as part,
               round(i.tax_total_cents::numeric * d.refund_card_cents / greatest(1, i.total_cents))::int as tax,
               round(i.technician_payout_cents::numeric * d.refund_card_cents / greatest(1, i.total_cents))::int as tech
        from public.job_disputes d join public.invoices i on i.job_id = d.job_id join public.jobs j on j.id = d.job_id
        left join public.profiles pr on pr.id = i.technician_id
        where d.refund_card_cents > 0 and d.refunded_at >= ${from}::timestamptz and d.refunded_at < ${to}::timestamptz) r`;
  }

  @Get('accounting')
  async accounting(@Query() query: unknown) {
    const { from, to, tz } = parse(Period, query);
    const sums = this.sql`
      coalesce(sum(subtotal_cents) filter (where kind = 'sale'), 0)::int as sales_cents,
      coalesce(-sum(subtotal_cents) filter (where kind = 'refund'), 0)::int as refunds_cents,
      sum(tax_cents)::int as tax_cents, sum(total_cents)::int as total_cents,
      sum(technician_cents)::int as technician_cents, sum(platform_cents)::int as platform_cents,
      count(*) filter (where kind = 'sale')::int as invoices`;
    const [totals, months, taxes] = await Promise.all([
      this.sql`select currency, ${sums},
                 coalesce(sum(total_cents) filter (where kind = 'sale' and invoice_status = 'issued'), 0)::int as unpaid_cents
               from (${this.ledger(from, to)}) l group by currency order by currency`,
      this.sql`select to_char(at at time zone ${tz}, 'YYYY-MM') as month, currency, ${sums}
               from (${this.ledger(from, to)}) l group by 1, 2 order by 1, 2`,
      this.sql`select l.currency, l.country, l.region, x.name, x.rate::float8 as rate,
                      round(sum(l.subtotal_cents))::int as taxable_cents, round(sum(x.amount_cents * l.factor))::int as tax_cents
               from (${this.ledger(from, to)}) l
               cross join lateral jsonb_to_recordset(l.tax_lines) as x(name text, rate numeric, amount_cents int)
               group by 1, 2, 3, 4, 5 order by l.country, l.region, x.name`,
    ]);
    return { totals, months, taxes };
  }

  /** The lines behind the totals, for the accountant's spreadsheet. */
  @Get('accounting/ledger')
  async lines(@Query() query: unknown) {
    const { from, to } = parse(Period, query);
    return this.sql`
      select kind, at, number, job_id, currency, billed_to, technician_name, country, region, invoice_status, tax_lines, factor::float8 as factor,
             subtotal_cents, tax_cents, total_cents, technician_cents, platform_cents
      from (${this.ledger(from, to)}) l order by at, number`;
  }
}
