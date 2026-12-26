import { Body, ConflictException, Controller, Inject, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { parse } from '../common/zod.js';

const Report = z.object({
  reason: z.enum(['abuse', 'sexual', 'scam', 'other']),
  details: z.string().trim().max(1000).optional(),
  block: z.boolean().default(false),
});
const REASON_LABEL = { abuse: 'insults, threats or harassment', sexual: 'sexual or inappropriate messages', scam: 'scam or paying outside the app', other: 'something else' };

/**
 * Report (and optionally block) the other person on a job, from the chat. A report opens an urgent support case for the
 * admins, who can read the chat and block the account. A block takes effect at once: the chat closes and the two are
 * never matched again (find_candidate_technicians). The job itself goes on until someone cancels it.
 */
@Controller('jobs/:id/report-person')
export class ChatSafetyController {
  constructor(@Inject(SQL) private readonly sql: Sql) {}

  @Post()
  @Roles('customer', 'technician')
  async report(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    const r = parse(Report, body);
    const [job] = await this.sql<{ customer_id: string; technician_id: string | null }[]>`
      select customer_id, assigned_technician_id as technician_id from public.jobs where id = ${id}::uuid`;
    if (!job || (job.customer_id !== user.id && job.technician_id !== user.id)) throw new NotFoundException('Job not found');
    if (!job.technician_id) throw new ConflictException('There is nobody to report on this job yet');
    const byCustomer = job.customer_id === user.id;
    const other = byCustomer ? job.technician_id : job.customer_id;
    const text = `Reported the ${byCustomer ? 'technician' : 'customer'} from the job chat: ${REASON_LABEL[r.reason]}.${r.block ? ' Also blocked them.' : ''}${r.details ? `\n${r.details}` : ''}`;
    await this.sql.begin(async (tx) => {
      if (r.block) {
        await tx`insert into public.user_blocks (blocker_id, blocked_id) values (${user.id}::uuid, ${other}::uuid) on conflict do nothing`;
      }
      // One open case per person and job: a second report is added to it as a note.
      await tx`select pg_advisory_xact_lock(hashtext(${`report:${id}:${user.id}`}))`;
      const subject = byCustomer ? 'Chat report: technician' : 'Chat report: customer';
      const [open] = await tx<{ id: string }[]>`
        select id from public.support_cases where job_id = ${id}::uuid and requester_id = ${user.id}::uuid and subject = ${subject} and status = 'open' limit 1`;
      let caseId = open?.id;
      if (caseId) await tx`update public.support_cases set updated_at = now() where id = ${caseId}::uuid`;
      else {
        const [c] = await tx<{ id: string }[]>`
          insert into public.support_cases (subject, category, priority, requester_id, job_id, opened_by)
          values (${subject}, ${byCustomer ? 'technician' : 'other'}, 'urgent', ${user.id}::uuid, ${id}::uuid, ${user.id}::uuid) returning id`;
        caseId = c!.id;
      }
      await tx`insert into public.support_case_events (case_id, kind, body, actor_id)
               values (${caseId}::uuid, ${open ? 'note' : 'opened'}, ${text}, ${user.id}::uuid)`;
    });
    return { reported: true, blocked: r.block };
  }
}
