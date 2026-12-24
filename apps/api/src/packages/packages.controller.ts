import { Body, ConflictException, Controller, Get, Header, Headers, HttpException, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { PACKAGE_CATEGORIES, PACKAGE_FAIL_REASONS, PACKAGE_PLACES, PACKAGE_REFUSE_REASONS, PACKAGE_SIZES, PACKAGE_TERMS_VERSION } from '@eze/shared';
import { z } from 'zod';
import { CurrentUser, Public, Roles, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { parse } from '../common/zod.js';
import { LegalService } from '../legal/legal.controller.js';
import { PackagesService } from './packages.service.js';
import { trackGonePage, trackPage } from './track-page.js';

const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);
const spot = { lat, lng, countryCode: z.string().length(2).optional(), regionCode: z.string().max(10).optional() };
const place = {
  ...spot,
  address: z.string().trim().min(3).max(300),
  unit: z.string().trim().max(60).optional(),
  place: z.enum(PACKAGE_PLACES),
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(7).max(25),
  instructions: z.string().trim().max(500).optional(),
};
const photo = z.string().min(3).max(300);
const parcel = { size: z.enum(PACKAGE_SIZES), weightKg: z.number().min(0.1).max(23).multipleOf(0.1) };

const Where = z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180), country: z.string().length(2).optional() });
const Quote = z.object({ pickup: z.object(spot), dropoff: z.object(spot), ...parcel });
const Create = z.object({
  direction: z.enum(['sending', 'receiving']),
  pickup: z.object({ ...place, method: z.enum(['curb', 'door']) }),
  dropoff: z.object({ ...place, method: z.enum(['curb', 'door', 'leave']) }),
  pinRequired: z.boolean(),
  ...parcel,
  category: z.enum(PACKAGE_CATEGORIES),
  contents: z.string().trim().min(3).max(200),
  declaredValueCents: z.number().int().min(0),
  photoPath: photo.optional(),
  speed: z.enum(['express', 'standard']),
  tipCents: z.number().int().min(0).max(20_000).default(0),
  expectedTotalCents: z.number().int().min(0),
  /** "It's sealed, it's allowed, and I agree to the package rules" */
  sealedConfirmed: z.literal(true),
  termsVersion: z.string().min(3).max(40),
  organizationId: z.uuid().optional(),
});
const PickedUp = z.object({ photoPath: photo, checked: z.literal(true) });
const Refuse = z.object({ reason: z.enum(PACKAGE_REFUSE_REASONS), note: z.string().trim().max(300).optional() })
  .refine((r) => r.reason !== 'other' || (r.note ?? '').length >= 3, { message: 'Please say why' });
const Deliver = z.object({
  pin: z.string().regex(/^\d{4}$/).optional(), receivedBy: z.string().trim().min(1).max(120).optional(), photoPath: photo.optional(),
  lat: lat.optional(), lng: lng.optional(),
});
const Fail = z.object({ reason: z.enum(PACKAGE_FAIL_REASONS), note: z.string().trim().max(500).optional(), photoPath: photo.optional() })
  .refine((r) => r.reason !== 'other' || (r.note ?? '').length >= 3, { message: 'Please say why' });
const Returned = z.object({ photoPath: photo, lat: lat.optional(), lng: lng.optional() });
const Courier = z.object({ offers: z.boolean(), termsVersion: z.string().max(40).optional() });

const AdminList = z.object({ view: z.enum(['active', 'attention', 'done', 'all']).default('active') });
const Close = z.object({ outcome: z.enum(['delivered', 'returned', 'cancelled']), note: z.string().trim().min(3).max(500) });
const CourierDecision = z.object({ approve: z.boolean(), note: z.string().trim().max(500).optional() })
  .refine((d) => d.approve || (d.note ?? '').length >= 3, { message: 'Please say why' });
const cents = z.number().int().min(0).max(100_000);
const Rate = z.object({
  isActive: z.boolean(), baseCents: cents, includedKm: z.number().min(0).max(50), perKmCents: cents, mediumCents: cents, largeCents: cents,
  expressCents: cents, returnPercent: z.number().int().min(0).max(100), maxKm: z.number().min(1).max(200), maxValueCents: z.number().int().min(100).max(1_000_000),
});
const SettingsInput = z.object({ enabled: z.boolean(), waitMinutes: z.number().int().min(1).max(60), standardHours: z.number().int().min(1).max(12) });

/** Send a package: price, order, and each step of the delivery. */
@Controller('packages')
export class PackagesController {
  constructor(@Inject(PackagesService) private readonly packages: PackagesService) {}

  /** Can packages be sent from here, from what price, and under which rules. */
  @Get('config')
  config(@Query() query: unknown) {
    const w = parse(Where, query);
    return this.packages.config({ lat: w.lat, lng: w.lng, countryCode: w.country });
  }

  @Post('quote')
  @Roles('customer')
  quote(@Body() body: unknown) {
    return this.packages.quote(parse(Quote, body));
  }

  @Post()
  @Roles('customer')
  create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.packages.create(user, parse(Create, body));
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.packages.get(id, user);
  }

  @Post(':id/new-pin')
  @Roles('customer')
  newPin(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.packages.newPin(id, user);
  }

  @Post(':id/leave-at-door')
  @Roles('customer')
  leaveAtDoor(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.packages.leaveAtDoor(id, user);
  }

  @Post(':id/pickup')
  @Roles('technician')
  pickedUp(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.packages.pickedUp(id, user, parse(PickedUp, body).photoPath);
  }

  @Post(':id/refuse')
  @Roles('technician')
  refuse(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { reason, note } = parse(Refuse, body);
    return this.packages.refuse(id, user, reason, note);
  }

  @Post(':id/at-dropoff')
  @Roles('technician')
  atDropoff(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.packages.atDropoff(id, user);
  }

  @Post(':id/deliver')
  @Roles('technician')
  deliver(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.packages.deliver(id, user, parse(Deliver, body));
  }

  @Post(':id/fail')
  @Roles('technician')
  fail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.packages.fail(id, user, parse(Fail, body));
  }

  @Post(':id/returned')
  @Roles('technician')
  returned(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.packages.returned(id, user, parse(Returned, body));
  }
}

interface CourierRow {
  offers: boolean;
  requested_at: Date | null;
  approved_at: Date | null;
  note: string | null;
  status: string;
  transport_mode: string | null;
  vehicle_text: string | null;
  has_licence: boolean;
  has_insurance: boolean;
}

/** A technician's own "deliver packages too" choice. An admin checks licence, insurance and vehicle before it counts. */
@Controller('couriers')
@Roles('technician')
export class CouriersController {
  constructor(
    @Inject(SQL) private readonly sql: Sql,
    @Inject(LegalService) private readonly legal: LegalService,
  ) {}

  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    const [t] = await this.sql<CourierRow[]>`
      select t.offers_delivery as offers, t.delivery_requested_at as requested_at, t.delivery_approved_at as approved_at, t.delivery_note as note,
             t.status, t.transport_mode, t.vehicle_text,
             exists (select 1 from public.technician_documents d where d.technician_id = t.id and d.kind = 'drivers_licence') as has_licence,
             exists (select 1 from public.technician_documents d where d.technician_id = t.id and d.kind = 'insurance') as has_insurance
      from public.technicians t where t.id = ${user.id}::uuid`;
    if (!t) throw new NotFoundException();
    return { ...t, termsVersion: PACKAGE_TERMS_VERSION };
  }

  @Put('me')
  async update(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { offers, termsVersion } = parse(Courier, body);
    if (offers) {
      await this.legal.requireAccepted(user, 'technician');
      if (termsVersion !== PACKAGE_TERMS_VERSION) throw new ConflictException('The package rules changed. Please update the app and read them again.');
      const me = await this.me(user);
      if (!me.transport_mode) throw new ConflictException('Choose how you get around in your profile first');
      if (['car', 'motorcycle'].includes(me.transport_mode) && !(me.has_licence && me.has_insurance)) {
        throw new ConflictException("Add your driver's licence and insurance in your documents first");
      }
    }
    // Turning it off and on again keeps an earlier approval; the first request (or one after a "no") goes to an admin.
    await this.sql`update public.technicians set offers_delivery = ${offers},
      delivery_requested_at = case when ${offers}::boolean and delivery_approved_at is null then now() else delivery_requested_at end,
      delivery_note = case when ${offers}::boolean and delivery_approved_at is null then null else delivery_note end
      where id = ${user.id}::uuid`;
    return this.me(user);
  }
}

@Controller('admin')
@Roles('admin')
export class AdminPackagesController {
  constructor(
    @Inject(SQL) private readonly sql: Sql,
    @Inject(PackagesService) private readonly packages: PackagesService,
  ) {}

  @Get('packages')
  list(@Query() query: unknown) {
    const { view } = parse(AdminList, query);
    return this.sql`
      select * from (
        select j.id, j.status, j.currency, j.price_cents, j.tip_cents, j.created_at, j.updated_at, d.direction, d.speed, d.size, d.distance_km::float as distance_km,
               d.pickup_address, d.dropoff_address, d.deliver_by, d.at_dropoff_at, d.failed_at, d.fail_reason, d.outcome, d.finished_at,
               c.full_name as customer_name, t.full_name as courier_name,
               (d.finished_at is null and d.deliver_by < now() and j.status in ('searching', 'offered', 'accepted', 'en_route', 'arrived', 'in_progress')) as late,
               (d.pin_attempts >= 5 and d.finished_at is null) as pin_locked,
               exists (select 1 from public.job_disputes x where x.job_id = j.id and x.status = 'open') as disputed
        from public.package_deliveries d join public.jobs j on j.id = d.job_id
        left join public.profiles c on c.id = j.customer_id left join public.profiles t on t.id = j.assigned_technician_id
        where j.status <> 'draft') p
      where ${view} = 'all'
         or (${view} = 'active' and status in ('searching', 'offered', 'accepted', 'en_route', 'arrived', 'in_progress'))
         or (${view} = 'done' and outcome is not null)
         or (${view} = 'attention' and (late or pin_locked or disputed or (failed_at is not null and finished_at is null)
             or (status in ('cancelled', 'expired') and updated_at > now() - interval '2 days')))
      order by updated_at desc limit 200`;
  }

  @Post('packages/:id/close')
  close(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { outcome, note } = parse(Close, body);
    return this.packages.adminClose(id, user, outcome, note);
  }

  @Get('package-setup')
  async setup() {
    const [settings, rates] = await Promise.all([
      this.packages.settings(),
      this.sql`
        select m.id as market_id, m.name, m.kind, m.country_code, m.currency, r.is_active, r.base_cents, r.included_km::float as included_km, r.per_km_cents,
               r.medium_cents, r.large_cents, r.express_cents, r.return_percent, r.max_km::float as max_km, r.max_value_cents, r.market_id is not null as has_rate
        from public.markets m left join public.package_rates r on r.market_id = m.id
        order by m.country_code, m.kind = 'city', m.name`,
    ]);
    return { settings, rates };
  }

  @Put('package-setup')
  async saveSettings(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const s = parse(SettingsInput, body);
    await this.sql.begin(async (tx) => {
      for (const [key, value] of [['packages_enabled', s.enabled], ['package_wait_minutes', s.waitMinutes], ['package_standard_hours', s.standardHours]] as const) {
        await tx`insert into public.platform_settings (key, value) values (${key}, ${tx.json(value)}) on conflict (key) do update set value = excluded.value`;
      }
      await tx`insert into public.audit_log (actor_id, action, entity, entity_id, details) values (${user.id}::uuid, 'update', 'package_settings', 'all', ${tx.json(s)})`;
    });
    return this.setup();
  }

  @Put('package-rates/:marketId')
  async saveRate(@Param('marketId', ParseUUIDPipe) marketId: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    const r = parse(Rate, body);
    const [m] = await this.sql`select 1 from public.markets where id = ${marketId}::uuid`;
    if (!m) throw new NotFoundException('Market not found');
    await this.sql.begin(async (tx) => {
      await tx`
        insert into public.package_rates (market_id, is_active, base_cents, included_km, per_km_cents, medium_cents, large_cents, express_cents, return_percent, max_km, max_value_cents, updated_by)
        values (${marketId}::uuid, ${r.isActive}, ${r.baseCents}, ${r.includedKm}, ${r.perKmCents}, ${r.mediumCents}, ${r.largeCents}, ${r.expressCents},
                ${r.returnPercent}, ${r.maxKm}, ${r.maxValueCents}, ${user.id}::uuid)
        on conflict (market_id) do update set is_active = excluded.is_active, base_cents = excluded.base_cents, included_km = excluded.included_km,
          per_km_cents = excluded.per_km_cents, medium_cents = excluded.medium_cents, large_cents = excluded.large_cents, express_cents = excluded.express_cents,
          return_percent = excluded.return_percent, max_km = excluded.max_km, max_value_cents = excluded.max_value_cents, updated_at = now(), updated_by = excluded.updated_by`;
      await tx`insert into public.audit_log (actor_id, action, entity, entity_id, details) values (${user.id}::uuid, 'update', 'package_rate', ${marketId}, ${tx.json(r)})`;
    });
    return this.setup();
  }

  /** Technicians who asked to deliver packages, those waiting for a decision first. */
  @Get('couriers')
  couriers() {
    return this.sql`
      select t.id, p.full_name, p.phone, t.status, t.offers_delivery, t.delivery_requested_at, t.delivery_approved_at, t.delivery_note, t.transport_mode, t.vehicle_text,
             (select json_agg(json_build_object('id', d.id, 'kind', d.kind, 'status', d.status)) from public.technician_documents d
              where d.technician_id = t.id and d.kind in ('drivers_licence', 'insurance')) as documents,
             (select count(*)::int from public.jobs j join public.package_deliveries k on k.job_id = j.id where j.assigned_technician_id = t.id and k.outcome = 'delivered') as delivered
      from public.technicians t join public.profiles p on p.id = t.id
      where t.delivery_requested_at is not null
      order by (t.delivery_approved_at is null and t.offers_delivery) desc, t.delivery_requested_at desc limit 200`;
  }

  @Post('couriers/:id')
  async decide(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { approve, note } = parse(CourierDecision, body);
    await this.sql.begin(async (tx) => {
      const r = await tx`update public.technicians set delivery_approved_at = ${approve ? tx`now()` : null}, delivery_note = ${note ?? null},
                           offers_delivery = case when ${approve}::boolean then offers_delivery else false end
                         where id = ${id}::uuid and delivery_requested_at is not null`;
      if (!r.count) throw new NotFoundException('Technician not found');
      await tx`insert into public.audit_log (actor_id, action, entity, entity_id, details)
               values (${user.id}::uuid, ${approve ? 'approve_courier' : 'decline_courier'}, 'technician', ${id}, ${tx.json({ note: note ?? null })})`;
    });
    return { id, approved: approve };
  }
}

/** The live page for the person at the other end. The link is the key: no account, nothing private on it. */
@Controller('track')
export class TrackController {
  constructor(@Inject(PackagesService) private readonly packages: PackagesService) {}

  @Get(':token')
  @Public()
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('X-Frame-Options', 'DENY')
  @Header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'")
  async track(@Param('token') token: string, @Query('lang') lang?: string, @Headers('accept-language') accept?: string) {
    const fallback = /^\s*fr/i.test(accept ?? '') ? 'fr' : 'en';
    const chosen = lang === 'fr' || lang === 'en' ? lang : fallback;
    if (!/^[\w-]{32,64}$/.test(token)) throw new HttpException(trackGonePage(chosen), 404);
    try {
      return trackPage(await this.packages.track(token), chosen);
    } catch (e) {
      if (e instanceof NotFoundException) throw new HttpException(trackGonePage(chosen), 404);
      throw e;
    }
  }
}
