import { randomBytes, randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { asActor, type DispatchConfig, type Sql } from '@eze/db';
import {
  MAX_PIN_ATTEMPTS, PACKAGE_MAX_KG, PACKAGE_TERMS_VERSION, estimateEtaMinutes, needsCar, packageStage, pricePackage, roadKm,
  type DropoffMethod, type JobStatus, type PackageCategory, type PackageDirection, type PackageFailReason, type PackagePlace, type PackageRate,
  type PackageRefuseReason, type PackageSize, type PackageSpeed, type PickupMethod,
} from '@eze/shared';
import type { AuthUser } from '../auth/auth.guard.js';
import { DISPATCH_CONFIG, SQL } from '../common/tokens.js';
import { JobsService, type MarketRow } from '../jobs/jobs.service.js';
import { LegalService } from '../legal/legal.controller.js';
import { PaymentsService } from '../payments/payments.service.js';

export interface Spot {
  lat: number;
  lng: number;
  countryCode?: string;
  regionCode?: string;
}
export interface PlaceInput extends Spot {
  address: string;
  unit?: string;
  place: PackagePlace;
  name: string;
  phone: string;
  instructions?: string;
}
export interface QuoteInput {
  pickup: Spot;
  dropoff: Spot;
  size: PackageSize;
  weightKg: number;
}
export interface CreatePackageInput {
  direction: PackageDirection;
  pickup: PlaceInput & { method: PickupMethod };
  dropoff: PlaceInput & { method: DropoffMethod };
  pinRequired: boolean;
  size: PackageSize;
  weightKg: number;
  category: PackageCategory;
  contents: string;
  declaredValueCents: number;
  photoPath?: string;
  speed: PackageSpeed;
  tipCents: number;
  /** What the app showed: price + tax + tip. The order is refused if our price is different. */
  expectedTotalCents: number;
  termsVersion: string;
  organizationId?: string;
}
type RateRow = PackageRate & { market_id: string; max_km: string; max_value_cents: number };
interface Settings {
  enabled: boolean;
  waitMinutes: number;
  standardHours: number;
}

/** Everything about one package, as stored. Never sent out as is: view() decides who sees what. */
interface PackageRow {
  id: string;
  customer_id: string;
  assigned_technician_id: string | null;
  status: JobStatus;
  payment_status: string;
  currency: string;
  price_cents: number;
  tip_cents: number;
  accepted_at: Date | null;
  created_at: Date;
  cancel_reason: string | null;
  cancelled_by: string | null;
  has_review: boolean;
  payout_cents: number;
  direction: PackageDirection;
  pickup_name: string; pickup_phone: string; pickup_address: string; pickup_unit: string | null; pickup_place: PackagePlace;
  pickup_method: PickupMethod; pickup_instructions: string | null; pickup_lat: number; pickup_lng: number;
  dropoff_name: string; dropoff_phone: string; dropoff_address: string; dropoff_unit: string | null; dropoff_place: PackagePlace;
  dropoff_method: DropoffMethod; dropoff_instructions: string | null; dropoff_lat: number; dropoff_lng: number;
  size: PackageSize; weight_kg: number; category: PackageCategory; contents: string; declared_value_cents: number;
  speed: PackageSpeed; distance_km: number; deliver_by: Date;
  price_lines: { code: string; amount_cents: number }[]; delivery_cents: number; return_fee_cents: number;
  pin: string | null; pin_attempts: number; tracking_token: string;
  picked_up_at: Date | null; at_dropoff_at: Date | null; failed_at: Date | null; fail_reason: PackageFailReason | null; fail_note: string | null;
  finished_at: Date | null; outcome: 'delivered' | 'returned' | null; received_by: string | null; pin_confirmed: boolean;
  finish_distance_m: number | null; closed_by_admin: string | null; contacts_erased_at: Date | null;
}

/** Statuses where the courier needs to reach the people at both ends. */
const ON_THE_JOB: JobStatus[] = ['accepted', 'en_route', 'arrived', 'in_progress'];
const point = (sql: Sql, p: Spot) => sql`extensions.st_setsrid(extensions.st_makepoint(${p.lng}, ${p.lat}), 4326)::extensions.geography`;
const MINUTE = 60_000;

/** +1 and ten digits (Canada and the USA), which is also what text messages need. */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (!/^[2-9]\d{9}$/.test(ten)) throw new BadRequestException('Please check the phone number');
  return `+1${ten}`;
}

/**
 * Send a package. A package is a job (jobs.kind = 'package'), so the card hold, the ring, chat, invoice and payout are the
 * same as for a repair; this service adds the price, the two addresses, and the proof at pickup and drop-off.
 */
@Injectable()
export class PackagesService {
  constructor(
    @Inject(SQL) private readonly sql: Sql,
    @Inject(DISPATCH_CONFIG) private readonly cfg: DispatchConfig,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(LegalService) private readonly legal: LegalService,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
  ) {}

  // ---------------------------------------------------------------- prices

  async settings(): Promise<Settings> {
    const rows = await this.sql<{ key: string; value: unknown }[]>`select key, value from public.platform_settings where key like 'package%'`;
    const get = (k: string) => rows.find((r) => r.key === k)?.value;
    return {
      enabled: get('packages_enabled') === true,
      waitMinutes: Number(get('package_wait_minutes') ?? 5),
      standardHours: Number(get('package_standard_hours') ?? 3),
    };
  }

  private async rate(marketId: string): Promise<RateRow | null> {
    const [r] = await this.sql<(RateRow & { is_active: boolean })[]>`select * from public.package_rate(${marketId}::uuid) where market_id is not null`;
    return r?.is_active ? { ...r, included_km: Number(r.included_km) } : null;
  }

  /** Can packages be sent from here, and under which rules? */
  async config(spot: Spot) {
    const settings = await this.settings();
    const market = await this.jobs.resolveMarket(spot.lat, spot.lng, spot.countryCode);
    const rate = market ? await this.rate(market.id) : null;
    return {
      available: settings.enabled && !!rate,
      currency: market?.currency ?? 'cad',
      fromCents: rate?.base_cents ?? null,
      maxKm: rate ? Number(rate.max_km) : null,
      maxValueCents: rate?.max_value_cents ?? null,
      returnPercent: rate?.return_percent ?? null,
      waitMinutes: settings.waitMinutes,
      termsVersion: PACKAGE_TERMS_VERSION,
      rate: rate && {
        base_cents: rate.base_cents, included_km: rate.included_km, per_km_cents: rate.per_km_cents,
        medium_cents: rate.medium_cents, large_cents: rate.large_cents, express_cents: rate.express_cents,
      },
    };
  }

  /** Checks the trip and works out everything the price and the promise depend on. */
  private async plan(input: QuoteInput) {
    const settings = await this.settings();
    if (!settings.enabled) throw new ConflictException('Package delivery is paused right now. Please try again later.');
    if (input.weightKg > PACKAGE_MAX_KG[input.size]) throw new BadRequestException('That package is too heavy for this size');
    const market = await this.jobs.resolveMarket(input.pickup.lat, input.pickup.lng, input.pickup.countryCode);
    const rate = market ? await this.rate(market.id) : null;
    if (!market || !rate) throw new BadRequestException("Package delivery isn't available in this area yet");
    const dropMarket = await this.jobs.resolveMarket(input.dropoff.lat, input.dropoff.lng, input.dropoff.countryCode);
    if (!dropMarket || dropMarket.country_code !== market.country_code) {
      throw new BadRequestException('We can only deliver within the same country');
    }
    const [d] = await this.sql<{ m: number }[]>`select extensions.st_distance(${point(this.sql, input.pickup)}, ${point(this.sql, input.dropoff)}) as m`;
    const straightM = d!.m;
    if (straightM < 30) throw new BadRequestException('Pickup and drop-off are the same place');
    const distanceKm = roadKm(straightM);
    if (distanceKm > Number(rate.max_km)) throw new BadRequestException('That trip is too far for a delivery');
    const courierMinutes = await this.nearestCourier(input, distanceKm);
    const tripMinutes = estimateEtaMinutes(straightM);
    const deliverBy = (speed: PackageSpeed) =>
      new Date(Date.now() + (speed === 'express' ? ((courierMinutes ?? 15) + tripMinutes + 15) * MINUTE : settings.standardHours * 60 * MINUTE));
    // Sales tax follows where the package is delivered. TODO(accountant): confirm.
    const taxRegion = dropMarket.region ?? input.dropoff.regionCode?.toUpperCase() ?? null;
    const taxes = (cents: number) => this.sql<{ name: string; rate: string; amount_cents: number }[]>`
      select name, rate, amount_cents from public.compute_taxes(${dropMarket.country_code}, ${taxRegion}, ${cents})`;
    return { market: market as MarketRow, rate, distanceKm, courierMinutes, tripMinutes, deliverBy, taxes, taxCountry: dropMarket.country_code, taxRegion };
  }

  /** Minutes for the nearest free courier who could take this package, or null when nobody is around right now. */
  private async nearestCourier(input: QuoteInput, distanceKm: number): Promise<number | null> {
    const [c] = await this.sql<{ m: number | null }[]>`
      select min(extensions.st_distance(t.last_location, ${point(this.sql, input.pickup)})) as m
      from public.technicians t join public.profiles p on p.id = t.id and not p.is_blocked
      where t.status = 'approved' and t.is_online and t.offers_delivery and t.delivery_approved_at is not null
        and t.last_location_at > now() - interval '5 minutes'
        and extensions.st_dwithin(t.last_location, ${point(this.sql, input.pickup)}, least(${this.cfg.searchRadiusKm}::numeric, t.service_radius_km) * 1000)
        and (t.transport_mode = 'car' or (not ${needsCar(input.size, input.weightKg)}::boolean
             and (t.transport_mode = 'motorcycle' or (t.transport_mode is not null and ${distanceKm}::numeric <= 8))))
        and not exists (select 1 from public.jobs a where a.assigned_technician_id = t.id and a.status in ('accepted', 'en_route', 'arrived', 'in_progress'))`;
    return c?.m == null ? null : estimateEtaMinutes(c.m);
  }

  /** The two delivery choices with their prices. The tip is added by the app: it goes to the courier untaxed. */
  async quote(input: QuoteInput) {
    const p = await this.plan(input);
    const options = await Promise.all((['express', 'standard'] as const).map(async (speed) => {
      const price = pricePackage(p.rate, { distanceKm: p.distanceKm, size: input.size, speed });
      const taxes = await p.taxes(price.deliveryCents);
      const sum = (rows: { amount_cents: number }[]) => rows.reduce((s, t) => s + Number(t.amount_cents), 0);
      const taxCents = sum(taxes);
      const withReturn = price.deliveryCents + price.returnFeeCents;
      return {
        speed, lines: price.lines, deliveryCents: price.deliveryCents, returnFeeCents: price.returnFeeCents,
        taxes, taxCents, totalCents: price.deliveryCents + taxCents, deliverBy: p.deliverBy(speed),
        // What a delivery that fails and comes back costs. The card hold covers this or the total with the tip, whichever is more.
        returnTotalCents: withReturn + sum(await p.taxes(withReturn)),
      };
    }));
    return {
      currency: p.market.currency, distanceKm: p.distanceKm, courierMinutes: p.courierMinutes,
      needsCar: needsCar(input.size, input.weightKg), maxValueCents: p.rate.max_value_cents, options,
    };
  }

  // ---------------------------------------------------------------- ordering

  /** Saves the package as a draft. Like a repair, it is sent with POST /jobs/:id/submit once the card hold is in place. */
  async create(user: AuthUser, input: CreatePackageInput) {
    await this.legal.requireAccepted(user, 'customer');
    if (input.termsVersion !== PACKAGE_TERMS_VERSION) {
      throw new ConflictException('The package rules changed. Please update the app and read them again.');
    }
    if (input.organizationId) {
      const [m] = await this.sql`select 1 from public.organization_members where organization_id = ${input.organizationId}::uuid
                                 and profile_id = ${user.id}::uuid and can_request`;
      if (!m) throw new ForbiddenException("You can't request support for this business");
    }
    this.assertOwnPhoto(user, input.photoPath);
    const pickupPhone = normalizePhone(input.pickup.phone);
    const dropoffPhone = normalizePhone(input.dropoff.phone);
    const p = await this.plan(input);
    if (input.declaredValueCents > p.rate.max_value_cents) throw new BadRequestException('That package is worth more than we can carry');
    const price = pricePackage(p.rate, { distanceKm: p.distanceKm, size: input.size, speed: input.speed });
    const tax = (await p.taxes(price.deliveryCents)).reduce((s, t) => s + Number(t.amount_cents), 0);
    if (price.deliveryCents + tax + input.tipCents !== input.expectedTotalCents) {
      throw new ConflictException({ message: 'The price just changed. Please check it again.', code: 'PRICE_CHANGED' });
    }
    const usePin = input.pinRequired && input.dropoff.method !== 'leave';
    const id = await asActor(this.sql, user.id, async (tx) => {
      const [job] = await tx<{ id: string }[]>`
        insert into public.jobs (kind, customer_id, organization_id, market_id, tax_country_code, tax_region_code, title, delivery_mode,
                                 price_cents, tip_cents, currency, location, address_text, match_mode)
        values ('package', ${user.id}::uuid, ${input.organizationId ?? null}::uuid, ${p.market.id}::uuid, ${p.taxCountry}, ${p.taxRegion},
                'Package delivery', 'onsite', ${price.deliveryCents}, ${input.tipCents}, ${p.market.currency},
                ${point(this.sql, input.pickup)}, ${input.pickup.address}, 'auto')
        returning id`;
      const a = input.pickup;
      const b = input.dropoff;
      await tx`
        insert into public.package_deliveries (job_id, direction,
          pickup_name, pickup_phone, pickup_address, pickup_unit, pickup_location, pickup_place, pickup_method, pickup_instructions,
          dropoff_name, dropoff_phone, dropoff_address, dropoff_unit, dropoff_location, dropoff_place, dropoff_method, dropoff_instructions,
          size, weight_kg, category, contents, declared_value_cents, sealed_confirmed_at, terms_version, terms_accepted_at,
          speed, distance_km, deliver_by, price_lines, delivery_cents, return_fee_cents, pin, tracking_token)
        values (${job!.id}::uuid, ${input.direction},
          ${a.name}, ${pickupPhone}, ${a.address}, ${a.unit || null}, ${point(this.sql, a)}, ${a.place}, ${a.method}, ${a.instructions || null},
          ${b.name}, ${dropoffPhone}, ${b.address}, ${b.unit || null}, ${point(this.sql, b)}, ${b.place}, ${b.method}, ${b.instructions || null},
          ${input.size}, ${input.weightKg}, ${input.category}, ${input.contents}, ${input.declaredValueCents}, now(), ${input.termsVersion}, now(),
          ${input.speed}, ${p.distanceKm}, ${p.deliverBy(input.speed)}, ${tx.json(price.lines)}, ${price.deliveryCents}, ${price.returnFeeCents},
          ${usePin ? newPin() : null}, ${randomBytes(24).toString('base64url')})`;
      if (input.photoPath) await this.addPhoto(tx, job!.id, 'package', input.photoPath, user);
      return job!.id;
    });
    return this.get(id, user);
  }

  // ---------------------------------------------------------------- reading

  private async load(where: { id: string } | { token: string }): Promise<PackageRow> {
    const [r] = await this.sql<PackageRow[]>`
      select j.id, j.customer_id, j.assigned_technician_id, j.status, j.payment_status, j.currency, j.price_cents, j.tip_cents, j.accepted_at,
             j.created_at, j.cancel_reason, j.cancelled_by, exists (select 1 from public.reviews v where v.job_id = j.id) as has_review,
             -- On the way back the courier earns the share of both trips, without the tip.
             case when d.failed_at is not null and d.finished_at is null
                  then round((d.delivery_cents + d.return_fee_cents) * coalesce(public.setting_text('technician_share_percent')::numeric, 70) / 100)::int
                  else round(j.price_cents * coalesce(public.setting_text('technician_share_percent')::numeric, 70) / 100)::int + j.tip_cents end as payout_cents,
             d.*, d.weight_kg::float as weight_kg, d.distance_km::float as distance_km,
             extensions.st_y(d.pickup_location::extensions.geometry) as pickup_lat, extensions.st_x(d.pickup_location::extensions.geometry) as pickup_lng,
             extensions.st_y(d.dropoff_location::extensions.geometry) as dropoff_lat, extensions.st_x(d.dropoff_location::extensions.geometry) as dropoff_lng
      from public.package_deliveries d join public.jobs j on j.id = d.job_id
      where ${'id' in where ? this.sql`j.id = ${where.id}::uuid` : this.sql`d.tracking_token = ${where.token}`}`;
    if (!r) throw new NotFoundException('Package not found');
    return r;
  }

  private async loadFor(id: string, user: AuthUser, who: 'customer' | 'courier' | 'any'): Promise<PackageRow> {
    const p = await this.load({ id });
    const isCustomer = p.customer_id === user.id;
    const isCourier = p.assigned_technician_id === user.id;
    const ok = who === 'customer' ? isCustomer : who === 'courier' ? isCourier : isCustomer || isCourier || user.role === 'admin';
    if (!ok) throw new NotFoundException('Package not found'); // don't reveal other people's packages
    return p;
  }

  /** Where the courier is and how long until the next stop, while they are driving to one. */
  private async live(p: PackageRow) {
    const stage = packageStage(p);
    const to = stage === 'accepted' || stage === 'to_pickup' || stage === 'returning' ? 'pickup' : stage === 'on_the_way' ? 'dropoff' : null;
    if (!to || !p.assigned_technician_id) return null;
    const [t] = await this.sql<{ lat: number; lng: number; m: number; last_location_at: Date }[]>`
      select extensions.st_y(t.last_location::extensions.geometry) as lat, extensions.st_x(t.last_location::extensions.geometry) as lng,
             extensions.st_distance(t.last_location, ${to === 'pickup' ? this.sql`d.pickup_location` : this.sql`d.dropoff_location`}) as m, t.last_location_at
      from public.technicians t join public.package_deliveries d on d.job_id = ${p.id}::uuid
      where t.id = ${p.assigned_technician_id}::uuid and t.last_location is not null`;
    return t ? { to, lat: t.lat, lng: t.lng, distanceKm: roadKm(t.m), etaMinutes: estimateEtaMinutes(t.m), updatedAt: t.last_location_at } : null;
  }

  trackingUrl(token: string) {
    return `${(process.env.PUBLIC_API_URL ?? `http://localhost:${process.env.API_PORT ?? 4000}`).replace(/\/$/, '')}/track/${token}`;
  }

  /** One package as the person asking may see it. The courier never gets the PIN, nor names and phones once it's over. */
  async get(id: string, user: AuthUser) {
    const p = await this.loadFor(id, user, 'any');
    const { waitMinutes } = await this.settings();
    const courierView = user.role !== 'admin' && p.customer_id !== user.id;
    const contacts = !courierView || ON_THE_JOB.includes(p.status);
    const end = (side: 'pickup' | 'dropoff') => ({
      address: p[`${side}_address`], lat: p[`${side}_lat`], lng: p[`${side}_lng`], place: p[`${side}_place`], method: p[`${side}_method`],
      name: contacts ? p[`${side}_name`] : null, phone: contacts ? p[`${side}_phone`] : null,
      unit: contacts ? p[`${side}_unit`] : null, instructions: contacts ? p[`${side}_instructions`] : null,
    });
    const photos = await this.sql<{ kind: string; storage_path: string; created_at: Date }[]>`
      select kind, storage_path, created_at from public.package_photos where job_id = ${id}::uuid order by created_at`;
    const base = {
      id: p.id, status: p.status, stage: packageStage(p), direction: p.direction, currency: p.currency,
      pickup: end('pickup'), dropoff: end('dropoff'),
      size: p.size, weightKg: p.weight_kg, category: p.category, contents: p.contents, declaredValueCents: p.declared_value_cents,
      speed: p.speed, distanceKm: p.distance_km, deliverBy: p.deliver_by, tipCents: p.tip_cents, pinRequired: p.pin !== null,
      createdAt: p.created_at, acceptedAt: p.accepted_at, pickedUpAt: p.picked_up_at, atDropoffAt: p.at_dropoff_at, failedAt: p.failed_at,
      failReason: p.fail_reason, finishedAt: p.finished_at, outcome: p.outcome, pinConfirmed: p.pin_confirmed,
      waitUntil: p.at_dropoff_at ? new Date(p.at_dropoff_at.getTime() + waitMinutes * MINUTE) : null, waitMinutes,
      photos,
    };
    if (courierView) {
      return { ...base, view: 'courier' as const, payoutCents: p.payout_cents, pinAttemptsLeft: Math.max(0, MAX_PIN_ATTEMPTS - p.pin_attempts) };
    }
    const [t] = p.assigned_technician_id
      ? await this.sql<{ name: string | null; avatar_url: string | null; rating_avg: number | null; rating_count: number; transport_mode: string | null; vehicle_text: string | null }[]>`
          select nullif(split_part(coalesce(f.full_name, ''), ' ', 1), '') as name, f.avatar_url, t.rating_avg::float as rating_avg, t.rating_count, t.transport_mode, t.vehicle_text
          from public.technicians t join public.profiles f on f.id = t.id where t.id = ${p.assigned_technician_id}::uuid`
      : [];
    const quote = await this.payments.quote(id);
    const customer = {
      ...base, view: 'customer' as const, pin: p.pin, pinLocked: p.pin_attempts >= MAX_PIN_ATTEMPTS, trackingUrl: this.trackingUrl(p.tracking_token),
      receivedBy: p.received_by, failNote: p.fail_note, paymentStatus: p.payment_status, hasReview: p.has_review,
      cancelReason: p.cancel_reason, cancelledByCourier: !!p.cancelled_by && p.cancelled_by === p.assigned_technician_id,
      priceLines: p.price_lines, deliveryCents: p.delivery_cents, returnFeeCents: p.return_fee_cents,
      taxes: quote.taxes, taxCents: quote.tax, totalCents: quote.subtotal + quote.tax + quote.tip,
      courier: t ? { id: p.assigned_technician_id!, name: t.name, avatarUrl: t.avatar_url, ratingAvg: t.rating_avg, ratingCount: t.rating_count, transportMode: t.transport_mode, vehicleText: t.vehicle_text } : null,
      live: await this.live(p),
    };
    if (user.role !== 'admin') return customer;
    const messages = await this.sql`select kind, status, created_at from public.package_messages where job_id = ${id}::uuid order by created_at`;
    return { ...customer, view: 'admin' as const, finishDistanceM: p.finish_distance_m, pinAttempts: p.pin_attempts, closedByAdmin: p.closed_by_admin !== null, contactsErased: p.contacts_erased_at !== null, messages };
  }

  // ---------------------------------------------------------------- customer, during the trip

  /** A new handoff code, for example after someone else saw it or it was typed wrong too many times. */
  async newPin(id: string, user: AuthUser) {
    const p = await this.loadFor(id, user, 'customer');
    if (!p.pin || p.finished_at || ['cancelled', 'expired'].includes(p.status)) throw new ConflictException('This package has no code to change');
    await this.sql`update public.package_deliveries set pin = ${newPin(p.pin)}, pin_attempts = 0 where job_id = ${id}::uuid and finished_at is null`;
    return this.get(id, user);
  }

  /** Nobody can meet the courier after all: leave it at the door, with a photo. */
  async leaveAtDoor(id: string, user: AuthUser) {
    const p = await this.loadFor(id, user, 'customer');
    if (p.dropoff_method === 'leave') return this.get(id, user);
    const r = ON_THE_JOB.includes(p.status) || ['searching', 'offered'].includes(p.status)
      ? await this.sql`update public.package_deliveries set dropoff_method = 'leave', pin = null where job_id = ${id}::uuid and finished_at is null` : null;
    if (!r?.count) throw new ConflictException("This package can't be changed any more");
    await this.notify(id, 'leave_at_door');
    return this.get(id, user);
  }

  // ---------------------------------------------------------------- courier

  /** The courier looked at the package, took a photo of it, and has it on board. */
  async pickedUp(id: string, user: AuthUser, photoPath: string) {
    const p = await this.loadFor(id, user, 'courier');
    if (p.status !== 'arrived') throw new ConflictException('Mark yourself arrived at the pickup first');
    this.assertOwnPhoto(user, photoPath);
    await asActor(this.sql, user.id, async (tx) => {
      await this.move(tx, id, 'arrived', 'in_progress');
      await tx`update public.package_deliveries set picked_up_at = now() where job_id = ${id}::uuid`;
      await this.addPhoto(tx, id, 'pickup', photoPath, user);
    });
    return this.get(id, user);
  }

  /** At the pickup the courier can say no (not allowed, not sealed, nobody there...). Nobody is charged. */
  async refuse(id: string, user: AuthUser, reason: PackageRefuseReason, note?: string) {
    const p = await this.loadFor(id, user, 'courier');
    if (p.status !== 'arrived') throw new ConflictException('You can only refuse a package at the pickup');
    await asActor(this.sql, user.id, async (tx) => {
      const r = await tx`update public.jobs set status = 'cancelled', cancelled_by = ${user.id}::uuid, cancel_reason = ${note ? `${reason}: ${note}` : reason}
                         where id = ${id}::uuid and status = 'arrived'`;
      if (!r.count) throw new ConflictException('Job changed, please refresh');
    });
    await this.payments.releaseQuietly(id);
    return this.get(id, user);
  }

  async atDropoff(id: string, user: AuthUser) {
    const p = await this.loadFor(id, user, 'courier');
    if (p.status !== 'in_progress') throw new ConflictException('Pick the package up first');
    const r = await this.sql`update public.package_deliveries set at_dropoff_at = now() where job_id = ${id}::uuid and at_dropoff_at is null`;
    if (r.count) await this.notify(id, 'at_dropoff');
    return this.get(id, user);
  }

  /**
   * Handed over. With a code: the right code is the proof. Without: who took it, and a photo. Left at the door: a photo.
   * Also works after a failed attempt, when the person shows up before the courier has gone back.
   */
  async deliver(id: string, user: AuthUser, input: { pin?: string; receivedBy?: string; photoPath?: string; lat?: number; lng?: number }) {
    const p = await this.loadFor(id, user, 'courier');
    if (p.status !== 'in_progress' || p.finished_at) throw new ConflictException('Pick the package up first');
    if (!p.at_dropoff_at) throw new ConflictException('Mark yourself at the drop-off first');
    this.assertOwnPhoto(user, input.photoPath);
    if (p.pin) {
      if (!input.pin) throw new BadRequestException('Ask the person for their 4-digit code');
      // Count the try first and in one statement, so several quick guesses can't share one attempt.
      const [t] = await this.sql<{ ok: boolean }[]>`
        update public.package_deliveries set pin_attempts = pin_attempts + 1
        where job_id = ${id}::uuid and pin_attempts < ${MAX_PIN_ATTEMPTS} returning pin = ${input.pin} as ok`;
      if (!t) throw new HttpException('Too many wrong codes. The customer can get a new code in their app.', HttpStatus.TOO_MANY_REQUESTS);
      if (!t.ok) throw new BadRequestException("That code isn't right. Please check it with the person.");
    } else {
      if (!input.photoPath) throw new BadRequestException('Take a photo of the delivered package');
      if (p.dropoff_method !== 'leave' && !input.receivedBy) throw new BadRequestException('Please say who took the package');
    }
    await asActor(this.sql, user.id, async (tx) => {
      await tx`update public.package_deliveries set finished_at = now(), outcome = 'delivered', pin_confirmed = ${p.pin !== null},
                 received_by = ${input.receivedBy ?? null}, finish_distance_m = ${this.distanceFrom(input, 'dropoff')}
               where job_id = ${id}::uuid`;
      if (input.photoPath) await this.addPhoto(tx, id, 'dropoff', input.photoPath, user);
      await this.move(tx, id, 'in_progress', 'completed');
    });
    await this.payments.afterCompleted(id);
    return this.get(id, user);
  }

  /** It can't be delivered: the package goes back to the pickup address, and the trip back is charged. */
  async fail(id: string, user: AuthUser, input: { reason: PackageFailReason; note?: string; photoPath?: string }) {
    const p = await this.loadFor(id, user, 'courier');
    if (p.status !== 'in_progress' || p.finished_at) throw new ConflictException('Pick the package up first');
    if (p.failed_at) return this.get(id, user);
    if (!p.at_dropoff_at) throw new ConflictException('Mark yourself at the drop-off first');
    if (input.reason === 'nobody_there') {
      if (p.dropoff_method === 'leave') throw new ConflictException('The customer asked you to leave this package at the door');
      const { waitMinutes } = await this.settings();
      if (Date.now() < p.at_dropoff_at.getTime() + waitMinutes * MINUTE) throw new ConflictException('Please wait a few more minutes, and call or message them');
    }
    this.assertOwnPhoto(user, input.photoPath);
    await asActor(this.sql, user.id, async (tx) => {
      const r = await tx`update public.package_deliveries set failed_at = now(), fail_reason = ${input.reason}, fail_note = ${input.note ?? null}
                         where job_id = ${id}::uuid and failed_at is null and finished_at is null`;
      if (!r.count) throw new ConflictException('Job changed, please refresh');
      if (input.photoPath) await this.addPhoto(tx, id, 'problem', input.photoPath, user);
    });
    await this.notify(id, 'failed');
    return this.get(id, user);
  }

  /** Back at the pickup address. The customer pays the delivery and the trip back, without the tip. */
  async returned(id: string, user: AuthUser, input: { photoPath: string; lat?: number; lng?: number }) {
    const p = await this.loadFor(id, user, 'courier');
    if (p.status !== 'in_progress' || !p.failed_at) throw new ConflictException('Only a package that could not be delivered goes back');
    this.assertOwnPhoto(user, input.photoPath);
    await asActor(this.sql, user.id, async (tx) => {
      await this.addPhoto(tx, id, 'return', input.photoPath, user);
      await tx`update public.package_deliveries set finished_at = now(), outcome = 'returned', finish_distance_m = ${this.distanceFrom(input, 'pickup')}
               where job_id = ${id}::uuid`;
      await tx`update public.jobs set price_cents = ${p.delivery_cents + p.return_fee_cents}, tip_cents = 0 where id = ${id}::uuid and status = 'in_progress'`;
      await this.move(tx, id, 'in_progress', 'completed');
    });
    await this.payments.afterCompleted(id);
    return this.get(id, user);
  }

  // ---------------------------------------------------------------- admin

  /** Closes a package that is stuck (lost phone, courier can't be reached...). Cancelled = nobody is charged. */
  async adminClose(id: string, user: AuthUser, outcome: 'delivered' | 'returned' | 'cancelled', note: string) {
    const p = await this.load({ id });
    if (p.finished_at || !(outcome === 'cancelled' ? ['searching', 'offered', ...ON_THE_JOB] : ['in_progress']).includes(p.status)) {
      throw new ConflictException("This package can't be closed that way");
    }
    await asActor(this.sql, user.id, async (tx) => {
      if (outcome === 'cancelled') {
        const r = await tx`update public.jobs set status = 'cancelled', cancelled_by = ${user.id}::uuid, cancel_reason = ${note}
                           where id = ${id}::uuid and status = ${p.status}::public.job_status`;
        if (!r.count) throw new ConflictException('Job changed, please refresh');
      } else {
        await tx`update public.package_deliveries set finished_at = now(), outcome = ${outcome}, closed_by_admin = ${user.id}::uuid where job_id = ${id}::uuid`;
        if (outcome === 'returned') {
          await tx`update public.jobs set price_cents = ${p.delivery_cents + p.return_fee_cents}, tip_cents = 0 where id = ${id}::uuid`;
        }
        await this.move(tx, id, 'in_progress', 'completed');
      }
      await tx`insert into public.audit_log (actor_id, action, entity, entity_id, details)
               values (${user.id}::uuid, ${`close_${outcome}`}, 'package', ${id}, ${tx.json({ note })})`;
    });
    if (outcome === 'cancelled') await this.payments.releaseQuietly(id);
    else await this.payments.afterCompleted(id);
    return this.get(id, user);
  }

  // ---------------------------------------------------------------- the other person's live page

  /** What the public tracking page may show. No addresses, no phones, no last names. */
  async track(token: string) {
    const p = await this.load({ token });
    const over = p.finished_at ?? (['cancelled', 'expired'].includes(p.status) ? p.created_at : null);
    if (over && Date.now() - over.getTime() > 7 * 24 * 60 * MINUTE) throw new NotFoundException('Package not found');
    const [who] = await this.sql<{ sender: string | null; courier: string | null; vehicle: string | null; locale: string | null }[]>`
      select nullif(split_part(coalesce(c.full_name, ''), ' ', 1), '') as sender, nullif(split_part(coalesce(t.full_name, ''), ' ', 1), '') as courier,
             k.vehicle_text as vehicle, c.locale
      from public.profiles c left join public.profiles t on t.id = ${p.assigned_technician_id}::uuid left join public.technicians k on k.id = t.id
      where c.id = ${p.customer_id}::uuid`;
    const live = await this.live(p);
    return {
      stage: packageStage(p), direction: p.direction, deliverBy: p.deliver_by, method: p.dropoff_method, finishedAt: p.finished_at,
      customerName: who?.sender ?? null, courierName: who?.courier ?? null, vehicle: who?.vehicle ?? null, locale: who?.locale ?? null,
      etaMinutes: live?.etaMinutes ?? null,
      // Only the receiver needs the code, and only until the package is handed over.
      pin: p.direction === 'sending' && !p.finished_at && ON_THE_JOB.includes(p.status) ? p.pin : null,
    };
  }

  // ---------------------------------------------------------------- helpers

  /** Steps that aren't a job status change still tell the customer or the courier (dispatch worker, eze_package_event). */
  private notify(id: string, step: 'at_dropoff' | 'failed' | 'leave_at_door') {
    return this.sql`select pg_notify('eze_package_event', ${JSON.stringify({ job_id: id, step })})`;
  }

  private async move(tx: Sql | Parameters<Parameters<typeof asActor>[2]>[0], id: string, from: JobStatus, to: JobStatus) {
    const r = await tx`update public.jobs set status = ${to}::public.job_status where id = ${id}::uuid and status = ${from}::public.job_status`;
    if (!r.count) throw new ConflictException('Job changed, please refresh');
  }

  private addPhoto(tx: Sql | Parameters<Parameters<typeof asActor>[2]>[0], id: string, kind: string, path: string, user: AuthUser) {
    return tx`insert into public.package_photos (job_id, kind, storage_path, uploaded_by) values (${id}::uuid, ${kind}, ${path}, ${user.id}::uuid)
              on conflict (storage_path) do nothing`;
  }

  private assertOwnPhoto(user: AuthUser, path?: string) {
    if (path !== undefined && !(path.startsWith(`${user.id}/`) && !path.includes('..'))) throw new BadRequestException('Upload the photo to your own folder');
  }

  private distanceFrom(at: { lat?: number; lng?: number }, end: 'pickup' | 'dropoff') {
    if (at.lat == null || at.lng == null) return null;
    const to = end === 'pickup' ? this.sql`pickup_location` : this.sql`dropoff_location`;
    return this.sql`extensions.st_distance(${to}, ${point(this.sql, { lat: at.lat, lng: at.lng })})::int`;
  }
}

function newPin(not?: string): string {
  for (;;) {
    const pin = String(randomInt(0, 10_000)).padStart(4, '0');
    if (pin !== not) return pin;
  }
}
