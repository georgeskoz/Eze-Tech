import { Body, ConflictException, Controller, Inject, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { parse } from '../common/zod.js';

const Decline = z.object({ reason: z.string().max(200).optional() });

@Controller('offers')
@Roles('technician')
export class OffersController {
  constructor(@Inject(SQL) private readonly sql: Sql) {}

  @Post(':id/accept')
  async accept(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    const [r] = await this.sql<{ ok: boolean }[]>`select public.accept_job_offer(${id}::uuid, ${user.id}::uuid) as ok`;
    if (!r?.ok) throw new ConflictException('This request is no longer available');
    const [job] = await this.sql<{ job_id: string }[]>`select job_id from public.job_offers where id = ${id}::uuid`;
    return { accepted: true, jobId: job!.job_id };
  }

  @Post(':id/decline')
  async decline(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { reason } = parse(Decline, body ?? {});
    const [r] = await this.sql<{ ok: boolean }[]>`select public.decline_job_offer(${id}::uuid, ${user.id}::uuid, ${reason ?? null}) as ok`;
    return { declined: !!r?.ok };
  }
}
