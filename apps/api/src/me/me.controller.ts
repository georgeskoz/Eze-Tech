import { Body, ConflictException, Controller, Delete, Get, Inject, Logger, NotFoundException, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { parse } from '../common/zod.js';

const Profile = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    locale: z.enum(['en', 'fr']).optional(),
  })
  .refine((v) => v.fullName !== undefined || v.locale !== undefined, { message: 'Nothing to update' });
const Address = z.object({
  label: z.string().trim().max(40).optional(),
  addressText: z.string().trim().min(5).max(300),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

/**
 * Removes a deleted account's sign-in and private files from Supabase. Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
 * on the server; without them the account is still anonymized and blocked in the database.
 */
export async function purgeFromSupabase(userId: string, docPaths: string[], env = process.env, fetchImpl: typeof fetch = fetch) {
  const url = env.SUPABASE_URL?.replace(/\/$/, '');
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { purged: false };
  const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  if (docPaths.length) {
    const r = await fetchImpl(`${url}/storage/v1/object/technician-documents`, { method: 'DELETE', headers, body: JSON.stringify({ prefixes: docPaths }) });
    if (!r.ok) throw new Error(`storage delete failed (${r.status})`);
  }
  const r = await fetchImpl(`${url}/auth/v1/admin/users/${userId}`, { method: 'DELETE', headers, body: JSON.stringify({ should_soft_delete: true }) });
  if (!r.ok && r.status !== 404) throw new Error(`auth delete failed (${r.status})`);
  return { purged: true };
}

/** The signed-in person's own account: name and language, saved addresses, and deleting the account. */
@Controller('me')
export class MeController {
  private readonly log = new Logger('MeController');
  constructor(@Inject(SQL) private readonly sql: Sql) {}

  @Get()
  async me(@CurrentUser() user: AuthUser) {
    const [p] = await this.sql`select id, role, full_name, phone, email, locale, created_at from public.profiles where id = ${user.id}::uuid`;
    return p;
  }

  @Put()
  async update(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { fullName, locale } = parse(Profile, body);
    const [p] = await this.sql`
      update public.profiles set full_name = coalesce(${fullName ?? null}, full_name), locale = coalesce(${locale ?? null}, locale)
      where id = ${user.id}::uuid returning id, role, full_name, phone, email, locale, created_at`;
    return p;
  }

  @Get('addresses')
  addresses(@CurrentUser() user: AuthUser) {
    return this.sql`
      select id, label, address_text, extensions.st_y(location::extensions.geometry) as lat, extensions.st_x(location::extensions.geometry) as lng
      from public.customer_addresses where customer_id = ${user.id}::uuid order by created_at`;
  }

  @Post('addresses')
  async addAddress(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const a = parse(Address, body);
    const [{ n }] = await this.sql<{ n: number }[]>`select count(*)::int as n from public.customer_addresses where customer_id = ${user.id}::uuid`;
    if (n >= 10) throw new ConflictException('You can save up to 10 addresses');
    const [row] = await this.sql`
      insert into public.customer_addresses (customer_id, label, address_text, location)
      values (${user.id}::uuid, ${a.label || null}, ${a.addressText}, extensions.st_setsrid(extensions.st_makepoint(${a.lng}, ${a.lat}), 4326)::extensions.geography)
      returning id, label, address_text, ${a.lat}::float8 as lat, ${a.lng}::float8 as lng`;
    return row;
  }

  @Delete('addresses/:id')
  async removeAddress(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    const r = await this.sql`delete from public.customer_addresses where id = ${id}::uuid and customer_id = ${user.id}::uuid`;
    if (r.count === 0) throw new NotFoundException('Address not found');
    return { removed: true };
  }

  /**
   * Delete my account (required by the App Store and Google Play). Personal details are erased; job, invoice and payment
   * records are kept without the name because tax law requires them.
   */
  @Delete()
  async remove(@CurrentUser() user: AuthUser) {
    let paths: string[];
    try {
      const [row] = await this.sql<{ paths: string[] }[]>`select public.delete_account(${user.id}::uuid) as paths`;
      paths = row?.paths ?? [];
    } catch (e) {
      if ((e as Error).message.includes('ACTIVE_JOB')) throw new ConflictException('Please finish or cancel your current job first.');
      throw e;
    }
    try {
      await purgeFromSupabase(user.id, paths);
    } catch (e) {
      // The account is already anonymized and blocked; log the id only so support can finish the clean-up.
      this.log.error(JSON.stringify({ evt: 'account_purge_failed', userId: user.id, reason: (e as Error).message }));
    }
    return { deleted: true };
  }
}
