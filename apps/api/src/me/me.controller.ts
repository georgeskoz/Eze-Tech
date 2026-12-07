import { Body, ConflictException, Controller, Delete, Get, Inject, Logger, NotFoundException, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { RepeatAccountsService } from '../accounts/repeat-accounts.service.js';
import { parse } from '../common/zod.js';

const Profile = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    locale: z.enum(['en', 'fr']).optional(),
  })
  .refine((v) => v.fullName !== undefined || v.locale !== undefined, { message: 'Nothing to update' });
const Device = z.object({
  /** Android ID (per app install signing key) or iOS identifier for vendor: survives a new phone number, not a new phone. */
  deviceId: z.string().trim().min(8).max(128),
  platform: z.enum(['ios', 'android']),
});
const Address = z.object({
  label: z.string().trim().max(40).optional(),
  addressText: z.string().trim().min(5).max(300),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

/** Postal code formats where Eze-Tech operates; other countries are only length-checked. */
const POSTAL: Record<string, RegExp> = { CA: /^[A-Za-z]\d[A-Za-z] ?\d[A-Za-z]\d$/, US: /^\d{5}(-\d{4})?$/ };
const Signup = z
  .object({
    accountType: z.enum(['personal', 'business']),
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    email: z.email().max(200),
    businessName: z.string().trim().min(2).max(200).optional(),
    address: z.object({
      countryCode: z.string().trim().length(2),
      regionCode: z.string().trim().min(1).max(10),
      city: z.string().trim().min(1).max(100),
      street: z.string().trim().min(3).max(200),
      postalCode: z.string().trim().min(3).max(12),
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
    }),
  })
  .refine((v) => v.accountType === 'personal' || !!v.businessName, { message: 'Please enter the business name' })
  .refine((v) => !POSTAL[v.address.countryCode.toUpperCase()] || POSTAL[v.address.countryCode.toUpperCase()]!.test(v.address.postalCode), {
    message: 'Please check the postal or ZIP code',
  });

/** "123 Main St, Ottawa, ON K1A 0B1, CA" */
export function formatAddress(a: { street: string; city: string; regionCode: string; postalCode: string; countryCode: string }) {
  const postal = a.countryCode.toUpperCase() === 'CA' ? a.postalCode.toUpperCase().replace(/^(\w{3})\s*(\w{3})$/, '$1 $2') : a.postalCode;
  return `${a.street}, ${a.city}, ${a.regionCode.toUpperCase()} ${postal}, ${a.countryCode.toUpperCase()}`;
}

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
  constructor(
    @Inject(SQL) private readonly sql: Sql,
    @Inject(RepeatAccountsService) private readonly repeat: RepeatAccountsService,
  ) {}

  /** The apps report the phone's id once per sign-in (repeat-account checks; stored only as a one-way hash). */
  @Post('device')
  async device(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const d = parse(Device, body);
    await this.repeat.record(user.id, [{ kind: 'device', value: `${d.platform}:${d.deviceId}` }]);
    return { ok: true };
  }

  @Get()
  async me(@CurrentUser() user: AuthUser) {
    const [p] = await this.sql`select id, role, full_name, phone, email, locale, created_at, account_type, first_name, last_name
                               from public.profiles where id = ${user.id}::uuid`;
    return p;
  }

  /**
   * Finish sign-up after the phone check: Personal or Business, name, email and the home (or business) address.
   * A business account also creates the business (the person signing up is its owner and contact).
   */
  @Post('signup')
  async signup(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const s = parse(Signup, body);
    const a = { ...s.address, countryCode: s.address.countryCode.toUpperCase(), regionCode: s.address.regionCode.toUpperCase(),
      postalCode: s.address.countryCode.toUpperCase() === 'CA' ? s.address.postalCode.toUpperCase() : s.address.postalCode };
    const text = formatAddress(a);
    const fullName = `${s.firstName} ${s.lastName}`;
    await this.sql.begin(async (tx) => {
      await tx`update public.profiles set account_type = ${s.accountType}, first_name = ${s.firstName}, last_name = ${s.lastName},
                 full_name = ${fullName}, email = ${s.email} where id = ${user.id}::uuid`;
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from public.customer_addresses where customer_id = ${user.id}::uuid`;
      if (n < 10) {
        await tx`insert into public.customer_addresses (customer_id, label, address_text, location, country_code, region_code, city, street, postal_code)
                 values (${user.id}::uuid, ${s.accountType === 'business' ? s.businessName! : 'Home'}, ${text},
                         extensions.st_setsrid(extensions.st_makepoint(${a.lng}, ${a.lat}), 4326)::extensions.geography,
                         ${a.countryCode}, ${a.regionCode}, ${a.city}, ${a.street}, ${a.postalCode})`;
      }
      if (s.accountType === 'business') {
        const [owned] = await tx`select organization_id from public.organization_members where profile_id = ${user.id}::uuid and role = 'owner' limit 1`;
        if (!owned) {
          const [org] = await tx<{ id: string }[]>`
            insert into public.organizations (legal_name, billing_email, address_text, country_code, region_code, city, street, postal_code, contact_name, created_by)
            values (${s.businessName!}, ${s.email}, ${text}, ${a.countryCode}, ${a.regionCode}, ${a.city}, ${a.street}, ${a.postalCode}, ${fullName}, ${user.id}::uuid)
            returning id`;
          await tx`insert into public.organization_members (organization_id, profile_id, role) values (${org!.id}::uuid, ${user.id}::uuid, 'owner')`;
        }
      }
    });
    await this.repeat.refreshProfile(user.id);
    return this.me(user);
  }

  @Put()
  async update(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { fullName, locale } = parse(Profile, body);
    const [p] = await this.sql`
      update public.profiles set full_name = coalesce(${fullName ?? null}, full_name), locale = coalesce(${locale ?? null}, locale)
      where id = ${user.id}::uuid returning id, role, full_name, phone, email, locale, created_at, account_type, first_name, last_name`;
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
      // Names from the newer sign-up columns are erased too.
      await this.sql`update public.profiles set first_name = null, last_name = null where id = ${user.id}::uuid`;
      await this.repeat.forget(user.id);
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
