import { Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { PaymentsService } from '../payments/payments.service.js';
import { parse } from '../common/zod.js';

export const DISPUTE_REASONS = ['not_fixed', 'damage', 'overcharged', 'no_show', 'behaviour', 'other'] as const;
/** Problems can be reported on jobs that have ended, for this many days. */
const WINDOW_DAYS = 14;
const ENDED = ['completed', 'paid', 'reviewed', 'cancelled'];

const Open = z.object({ reason: z.enum(DISPUTE_REASONS), details: z.string().trim().min(10).max(2000) });
/** An admin opens it for someone who phoned or emailed. No 14-day limit: the admin judges. */
const AdminOpen = Open.extend({ onBehalfOf: z.enum(['customer', 'technician']) });
const Resolve = z
  .object({
    outcome: z.enum(['refund_full', 'refund_partial', 'no_refund', 'other']),
    refundCents: z.number().int().min(1).optional(),
    note: z.string().trim().min(3).max(2000),
  })
  .refine((v) => v.outcome !== 'refund_partial' || v.refundCents != null, { message: 'Partial refund needs an amount', path: ['refundCents'] });
const ListQuery = z.object({ status: z.enum(['open', 'resolved']).default('open') });

/** "Report a problem" on a job, and the admin's decision. A refund decision is sent to the customer's card through Stripe. */
@Controller()
export class DisputesController {
  constructor(
    @Inject(SQL) private readonly sql: Sql,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
  ) {}

  private async party(jobId: string, user: AuthUser) {
    const [job] = await this.sql<{ id: string; customer_id: string; assigned_technician_id: string | null; status: string; updated_at: Date }[]>`
      select id, customer_id, assigned_technician_id, status, updated_at from public.jobs where id = ${jobId}::uuid`;
    if (!job) throw new NotFoundException('Job not found');
    if (user.role === 'admin') return { job, role: 'admin' as const };
    if (job.customer_id === user.id) return { job, role: 'customer' as const };
    if (job.assigned_technician_id === user.id) return { job, role: 'technician' as const };
    throw new NotFoundException('Job not found');
  }

  @Post('jobs/:id/disputes')
  @Roles('customer', 'technician')
  async open(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    const input = parse(Open, body);
    const { job, role } = await this.party(id, user);
    if (role === 'admin') throw new ConflictException('Admins resolve problems; they do not report them');
    if (!ENDED.includes(job.status)) throw new ConflictException('You can report a problem once the job has ended. While it is underway, use the chat.');
    if (Date.now() - new Date(job.updated_at).getTime() > WINDOW_DAYS * 86_400_000) {
      throw new ConflictException(`Problems can be reported up to ${WINDOW_DAYS} days after the job. Please contact support.`);
    }
    try {
      const [d] = await this.sql`
        insert into public.job_disputes (job_id, opened_by, opener_role, reason, details)
        values (${id}::uuid, ${user.id}::uuid, ${role}, ${input.reason}, ${input.details})
        returning id, job_id, opener_role, reason, details, status, created_at`;
      return d;
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new ConflictException('A problem is already open for this job. We will get back to you.');
      throw e;
    }
  }

  @Get('jobs/:id/disputes')
  async forJob(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    await this.party(id, user);
    return this.sql`
      select id, opener_role, reason, details, status, outcome, refund_cents, refund_status, resolution_note, created_at, resolved_at
      from public.job_disputes where job_id = ${id}::uuid order by created_at desc`;
  }

  @Get('admin/disputes')
  @Roles('admin')
  async list(@Query() query: unknown) {
    const { status } = parse(ListQuery, query);
    return this.sql`
      select d.id, d.job_id, d.opener_role, d.reason, d.details, d.status, d.outcome, d.refund_cents, d.refund_status, d.refund_error,
             d.resolution_note, d.created_at, d.resolved_at, j.title as job_title, j.status as job_status,
             j.price_cents, j.currency, o.full_name as opened_by_name, r.full_name as resolved_by_name, a.full_name as opened_by_admin_name,
             d.opened_by_admin is not null as opened_for_them
      from public.job_disputes d join public.jobs j on j.id = d.job_id
      left join public.profiles o on o.id = d.opened_by left join public.profiles r on r.id = d.resolved_by
      left join public.profiles a on a.id = d.opened_by_admin
      where d.status = ${status}
      order by case when ${status} = 'open' then d.created_at end asc, d.resolved_at desc nulls last
      limit 200`;
  }

  @Post('admin/jobs/:id/disputes')
  @Roles('admin')
  async openForSomeone(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { onBehalfOf, reason, details } = parse(AdminOpen, body);
    const { job } = await this.party(id, user);
    if (!ENDED.includes(job.status)) throw new ConflictException('A dispute can be opened once the job has ended');
    const person = onBehalfOf === 'customer' ? job.customer_id : job.assigned_technician_id;
    if (!person) throw new ConflictException('This job has no technician');
    try {
      return await this.sql.begin(async (tx) => {
        const [d] = await tx<{ id: string }[]>`
          insert into public.job_disputes (job_id, opened_by, opener_role, reason, details, opened_by_admin)
          values (${id}::uuid, ${person}::uuid, ${onBehalfOf}, ${reason}, ${details}, ${user.id}::uuid)
          returning id, job_id, opener_role, reason, details, status, created_at`;
        await tx`insert into public.audit_log (actor_id, action, entity, entity_id, details)
                 values (${user.id}::uuid, 'open', 'dispute', ${d!.id}, ${tx.json({ on_behalf_of: onBehalfOf, reason })})`;
        return d;
      });
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new ConflictException('This job already has an open dispute');
      throw e;
    }
  }

  @Post('admin/disputes/:id/resolve')
  @Roles('admin')
  async resolve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { outcome, refundCents, note } = parse(Resolve, body);
    const resolved = await this.sql.begin(async (tx) => {
      const [d] = await tx<{ price_cents: number | null; status: string }[]>`
        select j.price_cents, d.status from public.job_disputes d join public.jobs j on j.id = d.job_id where d.id = ${id}::uuid for update of d`;
      if (!d) throw new NotFoundException('Problem report not found');
      if (d.status !== 'open') throw new ConflictException('Already resolved');
      const price = d.price_cents ?? 0;
      const refund = outcome === 'refund_full' ? price : outcome === 'refund_partial' ? refundCents! : null;
      if (refund != null && refund > price) throw new ConflictException('A refund cannot be more than the job price');
      const [r] = await tx`
        update public.job_disputes
           set status = 'resolved', outcome = ${outcome}, refund_cents = ${refund}, refund_status = ${refund ? 'pending' : 'none'},
               resolution_note = ${note}, resolved_by = ${user.id}::uuid, resolved_at = now()
         where id = ${id}::uuid
         returning id, status, outcome, refund_cents, refund_status, resolution_note, resolved_at`;
      await tx`insert into public.audit_log (actor_id, action, entity, entity_id, details)
               values (${user.id}::uuid, 'resolve', 'dispute', ${id}, ${tx.json({ outcome, refund_cents: refund })})`;
      return r as { id: string; refund_status: string } & Record<string, unknown>;
    });
    // Send the money back on the customer's card right away (the payments sweep retries if Stripe is unreachable).
    if (resolved.refund_status === 'pending' && this.payments.enabled) {
      const status = await this.payments.refundDispute(id);
      return { ...resolved, refund_status: status ?? resolved.refund_status };
    }
    return resolved;
  }
}
