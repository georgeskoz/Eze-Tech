import { Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { JOB_STATUSES } from '@eze/shared';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { parse } from '../common/zod.js';
import { ACTIVE_JOB_STATUSES } from '../jobs/jobs.service.js';
import { RepeatAccountsService } from '../accounts/repeat-accounts.service.js';

const JobsQuery = z.object({
  /** active = searching, ringing or a technician on the job; attention = needs a look (stuck, cancelled by tech, reopened). */
  view: z.enum(['active', 'attention', 'all']).default('active'),
  status: z.enum(JOB_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
});
const CustomersQuery = z.object({ q: z.string().trim().max(100).optional() });
/** since: the start of the admin's own day, so "today" follows their time zone. */
const OverviewQuery = z.object({ since: z.iso.datetime({ offset: true }) });
const Block = z.object({ blocked: z.boolean(), note: z.string().trim().max(500).optional() });

const LIVE: string[] = ['searching', 'offered', ...ACTIVE_JOB_STATUSES];

/** Operations views for the admin portal: jobs board and customers. Status changes reuse the normal job endpoints. */
@Controller('admin')
@Roles('admin')
export class AdminController {
  constructor(
    @Inject(SQL) private readonly sql: Sql,
    @Inject(RepeatAccountsService) private readonly repeat: RepeatAccountsService,
  ) {}

  @Get('jobs')
  async jobs(@Query() query: unknown) {
    const { view, status, q } = parse(JobsQuery, query);
    const like = q ? `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
    return this.sql`
      select j.id, j.title, j.status, j.delivery_mode, j.match_mode, j.price_cents, j.currency, j.payment_status,
             j.created_at, j.updated_at, j.offer_attempts, j.address_text,
             m.name as market, c.full_name as customer_name, t.full_name as technician_name,
             (j.status = 'searching' and j.updated_at < now() - interval '10 minutes') as stuck,
             (select count(*)::int from public.job_messages jm where jm.job_id = j.id) as message_count
      from public.jobs j
      left join public.markets m on m.id = j.market_id
      left join public.profiles c on c.id = j.customer_id
      left join public.profiles t on t.id = j.assigned_technician_id
      where (${status ?? null}::public.job_status is null or j.status = ${status ?? null}::public.job_status)
        and (${view} <> 'active' or j.status::text = any(${LIVE}))
        and (${view} <> 'attention' or (
              (j.status = 'searching' and j.updated_at < now() - interval '10 minutes')
           or (j.status = 'cancelled' and j.cancelled_by = j.assigned_technician_id)
           or (j.status = 'expired' and j.updated_at > now() - interval '7 days')
           or exists (select 1 from public.job_status_history h where h.job_id = j.id
                      and h.from_status = 'pending_completion' and h.to_status = 'in_progress')))
        and (${like}::text is null or j.title ilike ${like} or c.full_name ilike ${like} or t.full_name ilike ${like}
             or c.email ilike ${like} or j.id::text = ${q ?? ''})
      order by j.updated_at desc limit 200`;
  }

  /** Everything about one job: details, people, status timeline, rings and the chat (for support and disputes). */
  @Get('jobs/:id')
  async job(@Param('id', ParseUUIDPipe) id: string) {
    const [job] = await this.sql`
      select j.id, j.title, j.description, j.ai_summary, j.status, j.delivery_mode, j.match_mode, j.price_cents, j.currency,
             j.payment_status, j.address_text, j.cancel_reason, j.created_at, j.updated_at, j.offer_attempts,
             m.name as market, s.name as service,
             json_build_object('id', c.id, 'name', c.full_name, 'email', c.email, 'phone', c.phone) as customer,
             case when t.id is null then null
                  else json_build_object('id', t.id, 'name', t.full_name, 'email', t.email, 'phone', t.phone) end as technician,
             cb.full_name as cancelled_by_name
      from public.jobs j
      left join public.markets m on m.id = j.market_id
      left join public.services s on s.id = j.service_id
      left join public.profiles c on c.id = j.customer_id
      left join public.profiles t on t.id = j.assigned_technician_id
      left join public.profiles cb on cb.id = j.cancelled_by
      where j.id = ${id}::uuid`;
    if (!job) throw new NotFoundException('Job not found');
    const [history, offers, messages, review] = await Promise.all([
      this.sql`select h.from_status, h.to_status, h.created_at, p.full_name as actor, h.note
               from public.job_status_history h left join public.profiles p on p.id = h.actor_id
               where h.job_id = ${id}::uuid order by h.created_at, h.id`,
      this.sql`select o.status, o.created_at, o.eta_minutes, p.full_name as technician
               from public.job_offers o left join public.profiles p on p.id = o.technician_id
               where o.job_id = ${id}::uuid order by o.created_at`,
      this.sql`select m.id::int as id, m.body, m.created_at, p.full_name as sender,
                      case when m.sender_id = j.customer_id then 'customer' else 'technician' end as sender_role
               from public.job_messages m join public.jobs j on j.id = m.job_id
               left join public.profiles p on p.id = m.sender_id
               where m.job_id = ${id}::uuid order by m.id`,
      this.sql`select rating, comment, created_at from public.reviews where job_id = ${id}::uuid`,
    ]);
    return { ...job, history, offers, messages, review: review[0] ?? null };
  }

  @Get('customers')
  async customers(@Query() query: unknown) {
    const { q } = parse(CustomersQuery, query);
    const like = q ? `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
    return this.sql`
      select p.id, p.full_name, p.email, p.phone, p.is_blocked, p.created_at,
             count(j.id)::int as jobs, count(j.id) filter (where j.status in ('completed', 'paid'))::int as completed,
             count(j.id) filter (where j.status = 'cancelled' and j.cancelled_by = p.id)::int as cancelled,
             max(j.created_at) as last_job_at
      from public.profiles p left join public.jobs j on j.customer_id = p.id
      where p.role = 'customer'
        and (${like}::text is null or p.full_name ilike ${like} or p.email ilike ${like} or p.phone ilike ${like})
      group by p.id order by max(j.created_at) desc nulls last, p.created_at desc limit 200`;
  }

  /** Numbers for the dashboard, and the technician share of each job (used on the prices page). */
  @Get('overview')
  async overview(@Query() query: unknown) {
    const { since } = parse(OverviewQuery, query);
    const [row] = await this.sql`
      select (select count(*)::int from public.technicians where is_online) as technicians_online,
             (select count(*)::int from public.technicians where status = 'approved') as technicians_approved,
             (select count(*)::int from public.jobs where created_at >= ${since}::timestamptz and status <> 'draft') as jobs_today,
             (select count(*)::int from public.jobs where accepted_at > now() - interval '7 days') as accepted_week,
             (select count(*)::int from public.jobs where accepted_at > now() - interval '7 days' and offer_attempts = 1) as first_ring_week,
             coalesce(public.setting_text('technician_share_percent')::numeric, 70)::float8 as technician_share_percent`;
    return row;
  }

  /** Latest invoices with the customer they belong to and both shares. */
  @Get('invoices')
  async invoices() {
    return this.sql`
      select i.*, p.full_name as customer_name, p.email as customer_email
      from public.invoices i left join public.profiles p on p.id = i.customer_id
      order by i.issued_at desc limit 500`;
  }

  /** Block or unblock a customer account (blocked accounts can't use the apps). Recorded in the audit log. */
  @Post('customers/:id/block')
  async block(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { blocked, note } = parse(Block, body);
    const r = await this.sql.begin(async (tx) => {
      const u = await tx`update public.profiles set is_blocked = ${blocked} where id = ${id}::uuid and role = 'customer'`;
      if (u.count) {
        await tx`insert into public.audit_log (actor_id, action, entity, entity_id, details)
                 values (${user.id}::uuid, ${blocked ? 'block' : 'unblock'}, 'customer', ${id}, ${tx.json({ note: note ?? null })})`;
      }
      return u;
    });
    if (r.count === 0) throw new NotFoundException('Customer not found');
    if (blocked) await this.repeat.banned(id);
    else await this.repeat.unbanned(id);
    return { id, is_blocked: blocked };
  }
}
