import { Body, ConflictException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { LegalService } from '../legal/legal.controller.js';
import { parse } from '../common/zod.js';

const Online = z.object({ online: z.boolean() });
const Location = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

@Controller('technicians')
export class TechniciansController {
  constructor(
    @Inject(SQL) private readonly sql: Sql,
    @Inject(LegalService) private readonly legal: LegalService,
  ) {}

  @Get('me')
  @Roles('technician')
  async me(@CurrentUser() user: AuthUser) {
    const [t] = await this.sql`select t.*, p.full_name from public.technicians t join public.profiles p using (id) where t.id = ${user.id}::uuid`;
    if (!t) throw new NotFoundException();
    const { last_location: _hidden, ...rest } = t;
    return rest;
  }

  @Get('me/offers/current')
  @Roles('technician')
  async currentOffer(@CurrentUser() user: AuthUser) {
    const [o] = await this.sql`
      select o.id, o.job_id, o.expires_at, o.eta_minutes, o.distance_m, j.title, j.description, j.address_text,
             j.delivery_mode, j.price_cents, j.currency,
             -- what the technician earns: their share of the pre-tax price (70%)
             round(j.price_cents * coalesce(public.setting_text('technician_share_percent')::numeric, 70) / 100)::int as payout_cents
      from public.job_offers o join public.jobs j on j.id = o.job_id
      where o.technician_id = ${user.id}::uuid and o.status = 'ringing' and o.expires_at > now()`;
    return o ?? null;
  }

  /** The job the technician is working on now, with what they need to get there. */
  @Get('me/jobs/active')
  @Roles('technician')
  async activeJob(@CurrentUser() user: AuthUser) {
    const [j] = await this.sql`
      select j.id, j.status, j.title, j.description, j.delivery_mode, j.address_text, j.price_cents, j.currency,
             extensions.st_y(j.location::extensions.geometry) as lat, extensions.st_x(j.location::extensions.geometry) as lng,
             split_part(coalesce(p.full_name, ''), ' ', 1) as customer_first_name, o.legal_name as business_name,
             round(j.price_cents * coalesce(public.setting_text('technician_share_percent')::numeric, 70) / 100)::int as payout_cents,
             j.accepted_at
      from public.jobs j
      join public.profiles p on p.id = j.customer_id
      left join public.organizations o on o.id = j.organization_id
      where j.assigned_technician_id = ${user.id}::uuid
        and j.status in ('accepted', 'en_route', 'arrived', 'in_progress', 'pending_completion')
      order by j.accepted_at desc nulls last
      limit 1`;
    return j ?? null;
  }

  /** Recent finished jobs and what the technician earned (their share of the pre-tax price). */
  @Get('me/jobs/history')
  @Roles('technician')
  async history(@CurrentUser() user: AuthUser) {
    return this.sql`
      select j.id, j.status, j.title, j.delivery_mode, j.completed_at, j.currency,
             coalesce(i.technician_payout_cents,
                      round(j.price_cents * coalesce(public.setting_text('technician_share_percent')::numeric, 70) / 100)::int) as payout_cents,
             r.rating
      from public.jobs j
      left join public.invoices i on i.job_id = j.id
      left join public.reviews r on r.job_id = j.id
      where j.assigned_technician_id = ${user.id}::uuid and j.status in ('completed', 'paid', 'reviewed')
      order by j.completed_at desc nulls last
      limit 50`;
  }

  @Post('me/online')
  @Roles('technician')
  async setOnline(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { online } = parse(Online, body);
    if (online) await this.legal.requireAccepted(user, 'technician');
    const r = await this.sql`update public.technicians set is_online = ${online}
                             where id = ${user.id}::uuid and (${!online} or status = 'approved')`;
    if (r.count === 0) throw new ConflictException('Your profile is still being reviewed');
    return { online };
  }

  @Post('me/location')
  @Roles('technician')
  async setLocation(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { lat, lng } = parse(Location, body);
    await this.sql`update public.technicians
      set last_location = extensions.st_setsrid(extensions.st_makepoint(${lng}, ${lat}), 4326)::extensions.geography,
          last_location_at = now()
      where id = ${user.id}::uuid`;
    return { ok: true };
  }

  @Post(':id/approve')
  @Roles('admin')
  async approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    const r = await this.sql`update public.technicians set status = 'approved', approved_at = now()
                             where id = ${id}::uuid and status in ('pending_review', 'suspended')`;
    if (r.count === 0) throw new NotFoundException();
    await this.sql`insert into public.audit_log (actor_id, action, entity, entity_id) values (${user.id}::uuid, 'approve', 'technician', ${id})`;
    return { approved: true };
  }
}
