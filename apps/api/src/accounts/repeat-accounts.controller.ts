import { Body, Controller, Get, Inject, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { parse } from '../common/zod.js';
import { RepeatAccountsService } from './repeat-accounts.service.js';

const ListQuery = z.object({ status: z.enum(['open', 'same_person', 'not_same', 'all']).default('open') });
const Decide = z.object({
  decision: z.enum(['same_person', 'not_same']),
  note: z.string().trim().max(500).optional(),
});

/** Admin review of possible repeat accounts (a blocked or suspended person signing up again). */
@Controller('admin/repeat-accounts')
@Roles('admin')
export class RepeatAccountsController {
  constructor(
    @Inject(SQL) private readonly sql: Sql,
    @Inject(RepeatAccountsService) private readonly repeat: RepeatAccountsService,
  ) {}

  @Get()
  async list(@Query() query: unknown) {
    const { status } = parse(ListQuery, query);
    const person = (alias: string) => this.sql.unsafe(`json_build_object(
        'id', ${alias}.id, 'role', ${alias}.role, 'full_name', ${alias}.full_name, 'phone', ${alias}.phone, 'email', ${alias}.email,
        'avatar_url', ${alias}.avatar_url, 'created_at', ${alias}.created_at, 'banned_at', ${alias}.banned_at, 'is_blocked', ${alias}.is_blocked,
        'technician_status', (select t.status from public.technicians t where t.id = ${alias}.id),
        'review_note', (select t.review_note from public.technicians t where t.id = ${alias}.id),
        'block_note', (select a.details ->> 'note' from public.audit_log a
                       where a.entity_id = ${alias}.id::text and a.action in ('block', 'suspend') order by a.id desc limit 1))`);
    return this.sql`
      select m.id, m.kinds, m.status, m.note, m.created_at, m.updated_at, m.reviewed_at,
             ${person('n')} as account, ${person('b')} as matched_account
      from public.account_matches m
      join public.profiles n on n.id = m.user_id
      join public.profiles b on b.id = m.matched_user_id
      where ${status} = 'all' or m.status = ${status}
      order by (m.status = 'open') desc, m.updated_at desc limit 200`;
  }

  @Get('count')
  async count() {
    const [r] = await this.sql<{ open: number }[]>`select count(*)::int as open from public.account_matches where status = 'open'`;
    return r;
  }

  /** Same person: the new account is blocked (customer) or suspended (technician). Not the same: the flag is cleared. */
  @Post(':id')
  async decide(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { decision, note } = parse(Decide, body);
    const [m] = await this.sql<{ user_id: string; role: string }[]>`
      update public.account_matches m set status = ${decision}, note = ${note ?? null}, reviewed_by = ${user.id}::uuid,
             reviewed_at = now(), updated_at = now()
      from public.profiles p where m.id = ${id} and p.id = m.user_id
      returning m.user_id, p.role`;
    if (!m) throw new NotFoundException('Match not found');
    const why = note || 'Same person as a blocked or suspended account';
    if (decision === 'same_person') {
      await this.sql.begin(async (tx) => {
        if (m.role === 'technician') {
          await tx`update public.technicians set status = 'suspended', is_online = false, review_note = ${why}, reviewed_at = now(),
                     reviewed_by = ${user.id}::uuid where id = ${m.user_id}::uuid`;
        } else if (m.role === 'customer') {
          await tx`update public.profiles set is_blocked = true where id = ${m.user_id}::uuid`;
        }
        await tx`insert into public.audit_log (actor_id, action, entity, entity_id, details)
                 values (${user.id}::uuid, ${m.role === 'technician' ? 'suspend' : 'block'}, ${m.role}, ${m.user_id}, ${tx.json({ note: why, repeat_match: id })})`;
      });
      await this.repeat.banned(m.user_id);
    } else {
      await this.sql`insert into public.audit_log (actor_id, action, entity, entity_id, details)
                     values (${user.id}::uuid, 'repeat_cleared', 'profile', ${m.user_id}, ${this.sql.json({ note: note ?? null, repeat_match: id })})`;
    }
    return { id, status: decision };
  }
}
