import { Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { parse } from '../common/zod.js';

const CreateOrg = z.object({
  legalName: z.string().trim().min(2).max(200),
  billingEmail: z.email().optional(),
  phone: z.string().max(30).optional(),
  addressText: z.string().max(300).optional(),
  countryCode: z.string().length(2).optional(),
  regionCode: z.string().max(10).optional(),
  gstNumber: z.string().max(30).optional(),
  qstNumber: z.string().max(30).optional(),
});
const AddContact = z
  .object({
    email: z.email().optional(),
    phone: z.string().max(30).optional(),
    fullName: z.string().max(120).optional(),
    jobTitle: z.string().max(120).optional(),
  })
  .refine((v) => v.email || v.phone, 'email or phone is required');

/** Business accounts: a company with several contact people who can each request support on its behalf. */
@Controller('organizations')
@Roles('customer')
export class OrganizationsController {
  constructor(@Inject(SQL) private readonly sql: Sql) {}

  @Post()
  async create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const o = parse(CreateOrg, body);
    return this.sql.begin(async (tx) => {
      const [org] = await tx`
        insert into public.organizations (legal_name, billing_email, phone, address_text, country_code, region_code, gst_number, qst_number, created_by)
        values (${o.legalName}, ${o.billingEmail ?? null}, ${o.phone ?? null}, ${o.addressText ?? null}, ${o.countryCode?.toUpperCase() ?? null},
                ${o.regionCode?.toUpperCase() ?? null}, ${o.gstNumber ?? null}, ${o.qstNumber ?? null}, ${user.id}::uuid)
        returning *`;
      await tx`insert into public.organization_members (organization_id, profile_id, role) values (${org!.id}, ${user.id}::uuid, 'owner')`;
      return org;
    });
  }

  /** Businesses I belong to, with my role. */
  @Get('mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.sql`
      select o.id, o.legal_name, m.role, m.can_request
      from public.organization_members m join public.organizations o on o.id = m.organization_id
      where m.profile_id = ${user.id}::uuid order by o.legal_name`;
  }

  @Get(':id/contacts')
  async contacts(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    await this.requireOwner(id, user);
    const members = await this.sql`
      select p.id, p.full_name, p.email, p.phone, m.role, m.job_title, m.can_request
      from public.organization_members m join public.profiles p on p.id = m.profile_id
      where m.organization_id = ${id}::uuid order by m.role, p.full_name`;
    const invites = await this.sql`
      select id, email, phone, full_name, job_title, created_at from public.organization_invites
      where organization_id = ${id}::uuid and accepted_at is null order by created_at`;
    return { members, invites };
  }

  /** Add a contact person: joins right away if they already have an account, otherwise when they sign up. */
  @Post(':id/contacts')
  async addContact(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    await this.requireOwner(id, user);
    const c = parse(AddContact, body);
    const [existing] = await this.sql<{ id: string }[]>`
      select id from public.profiles
      where (${c.email ?? null}::text is not null and lower(email) = lower(${c.email ?? null}))
         or (${c.phone ?? null}::text is not null and phone = ${c.phone ?? null})
      limit 1`;
    if (existing) {
      await this.sql`insert into public.organization_members (organization_id, profile_id, job_title)
                     values (${id}::uuid, ${existing.id}::uuid, ${c.jobTitle ?? null}) on conflict do nothing`;
      return { added: true, invited: false };
    }
    await this.sql`insert into public.organization_invites (organization_id, email, phone, full_name, job_title, invited_by)
                   values (${id}::uuid, ${c.email ?? null}, ${c.phone ?? null}, ${c.fullName ?? null}, ${c.jobTitle ?? null}, ${user.id}::uuid)`;
    return { added: false, invited: true };
  }

  private async requireOwner(orgId: string, user: AuthUser) {
    if (user.role === 'admin') return;
    const [m] = await this.sql`select 1 from public.organization_members
                               where organization_id = ${orgId}::uuid and profile_id = ${user.id}::uuid and role = 'owner'`;
    if (!m) throw new NotFoundException('Business not found');
  }
}
