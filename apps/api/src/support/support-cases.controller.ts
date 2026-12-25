import { Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { parse } from '../common/zod.js';

const Text = z.string().trim().min(3).max(4000);
const List = z.object({ status: z.enum(['open', 'closed']).default('open'), q: z.string().trim().max(100).optional() });
const Open = z.object({
  subject: z.string().trim().min(3).max(200),
  details: Text,
  category: z.enum(['booking', 'payment', 'technician', 'account', 'app', 'other']).default('other'),
  priority: z.enum(['normal', 'urgent']).default('normal'),
  /** The person's account, when the case is opened from their page or their job. */
  requesterId: z.uuid().optional(),
  /** Email, phone or name typed by the admin. An email or phone of an existing account links the case to it. */
  contact: z.string().trim().max(200).optional(),
  jobId: z.uuid().optional(),
});
const Note = z.object({ note: Text });

/**
 * Support cases: questions and complaints that aren't a dispute about a finished job. Admins open them (someone wrote to
 * the support address or phoned), keep notes, close them with what was done, and can reopen them. Admins only.
 */
@Controller('admin/cases')
@Roles('admin')
export class SupportCasesController {
  constructor(@Inject(SQL) private readonly sql: Sql) {}

  @Get()
  async list(@Query() query: unknown) {
    const { status, q } = parse(List, query);
    const like = q ? `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
    return this.sql`
      select ${this.columns()}
      from public.support_cases c ${this.joins()}
      where c.status = ${status}
        and (${like}::text is null or c.subject ilike ${like} or c.contact ilike ${like} or c.number::text = ${q?.replace(/^#/, '') ?? ''}
             or p.full_name ilike ${like} or p.email ilike ${like} or p.phone ilike ${like})
      order by (c.status = 'open' and c.priority = 'urgent') desc, case when c.status = 'open' then c.created_at end, c.closed_at desc
      limit 200`;
  }

  @Get('count')
  async count() {
    const [r] = await this.sql`select count(*)::int as open from public.support_cases where status = 'open'`;
    return r;
  }

  @Get(':id')
  async one(@Param('id', ParseUUIDPipe) id: string) {
    const [c] = await this.sql`select ${this.columns()} from public.support_cases c ${this.joins()} where c.id = ${id}::uuid`;
    if (!c) throw new NotFoundException('Support case not found');
    const events = await this.sql`
      select e.id::int as id, e.kind, e.body, e.created_at, a.full_name as actor
      from public.support_case_events e left join public.profiles a on a.id = e.actor_id
      where e.case_id = ${id}::uuid order by e.id`;
    return { ...c, events };
  }

  @Post()
  async open(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const i = parse(Open, body);
    const requesterId = i.requesterId ?? (i.contact ? await this.findAccount(i.contact) : null);
    if (i.requesterId && !(await this.sql`select 1 from public.profiles where id = ${i.requesterId}::uuid`).length) throw new NotFoundException('Account not found');
    if (i.jobId && !(await this.sql`select 1 from public.jobs where id = ${i.jobId}::uuid`).length) throw new NotFoundException('Job not found');
    const id = await this.sql.begin(async (tx) => {
      // With an account, the contact is read from it (and disappears with it), so no copy is kept here.
      const [c] = await tx<{ id: string }[]>`
        insert into public.support_cases (subject, category, priority, requester_id, contact, job_id, opened_by)
        values (${i.subject}, ${i.category}, ${i.priority}, ${requesterId}::uuid, ${requesterId ? null : i.contact || null}, ${i.jobId ?? null}::uuid, ${user.id}::uuid)
        returning id`;
      await tx`insert into public.support_case_events (case_id, kind, body, actor_id) values (${c!.id}::uuid, 'opened', ${i.details}, ${user.id}::uuid)`;
      return c!.id;
    });
    return this.one(id);
  }

  @Post(':id/notes')
  async note(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { note } = parse(Note, body);
    await this.sql.begin(async (tx) => {
      const r = await tx`update public.support_cases set updated_at = now() where id = ${id}::uuid`;
      if (r.count === 0) throw new NotFoundException('Support case not found');
      await tx`insert into public.support_case_events (case_id, kind, body, actor_id) values (${id}::uuid, 'note', ${note}, ${user.id}::uuid)`;
    });
    return this.one(id);
  }

  @Post(':id/close')
  close(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.move(id, user, 'closed', parse(Note, body).note);
  }

  @Post(':id/reopen')
  reopen(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.move(id, user, 'open', parse(Note, body).note);
  }

  private async move(id: string, user: AuthUser, to: 'open' | 'closed', note: string) {
    await this.sql.begin(async (tx) => {
      const r = await tx`update public.support_cases set status = ${to}, closed_at = ${to === 'closed' ? tx`now()` : null}, updated_at = now()
                         where id = ${id}::uuid and status <> ${to}`;
      if (r.count === 0) {
        if (!(await tx`select 1 from public.support_cases where id = ${id}::uuid`).length) throw new NotFoundException('Support case not found');
        throw new ConflictException('This case was already changed, please refresh');
      }
      await tx`insert into public.support_case_events (case_id, kind, body, actor_id)
               values (${id}::uuid, ${to === 'closed' ? 'closed' : 'reopened'}, ${note}, ${user.id}::uuid)`;
    });
    return this.one(id);
  }

  /** The account with this email or phone. Phones match with or without the +1 and punctuation. */
  private async findAccount(contact: string): Promise<string | null> {
    const digits = contact.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    const isPhone = digits.length === 10 && /^[\d\s()+.-]+$/.test(contact);
    if (!isPhone && !contact.includes('@')) return null;
    const rows = await this.sql<{ id: string }[]>`
      select id from public.profiles
      where deleted_at is null and ${isPhone ? this.sql`right(regexp_replace(phone, '\\D', '', 'g'), 10) = ${digits}` : this.sql`lower(email) = ${contact.toLowerCase()}`}
      limit 2`;
    return rows.length === 1 ? rows[0]!.id : null; // two accounts with the same email: don't guess
  }

  private columns() {
    return this.sql`c.id, c.number, c.subject, c.category, c.priority, c.status, c.contact, c.created_at, c.updated_at, c.closed_at,
      c.requester_id, p.full_name as requester_name, p.email as requester_email, p.phone as requester_phone, p.role as requester_role,
      c.job_id, j.title as job_title, o.full_name as opened_by_name`;
  }
  private joins() {
    return this.sql`left join public.profiles p on p.id = c.requester_id left join public.jobs j on j.id = c.job_id
      left join public.profiles o on o.id = c.opened_by`;
  }
}
