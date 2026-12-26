import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { asActor, dispatchNext, rankCandidates, ringTechnician, type DispatchConfig, type Sql } from '@eze/db';
import { canTransition, estimateEtaMinutes, type JobStatus } from '@eze/shared';
import type { AuthUser } from '../auth/auth.guard.js';
import { DISPATCH_CONFIG, SQL } from '../common/tokens.js';
import { LegalService } from '../legal/legal.controller.js';
import { PaymentsService } from '../payments/payments.service.js';
import { isAbusive } from './abuse-filter.js';

export interface JobRow {
  id: string;
  customer_id: string;
  assigned_technician_id: string | null;
  status: JobStatus;
  match_mode: 'auto' | 'customer_pick';
  delivery_mode: 'onsite' | 'remote';
  service_id: string | null;
  price_cents: number | null;
  currency: string;
  payment_status: string;
  title: string;
  description: string | null;
  category_id: string | null;
  required_skill_ids: string[];
  address_text: string | null;
  lat: number | null;
  lng: number | null;
  offer_attempts: number;
  has_review: boolean;
  /** How many times a technician handed this job back. */
  handback_count?: number;
  created_at: Date;
  updated_at: Date;
}

export const HANDBACK_REASONS = ['cant_fix', 'not_my_skills', 'cant_get_there', 'customer_unreachable', 'other'] as const;
export type HandBackReason = (typeof HANDBACK_REASONS)[number];
/** A technician can hand a job back until the work starts. */
export const HANDBACK_FROM: JobStatus[] = ['accepted', 'en_route', 'arrived'];

/** Statuses where a technician is on the job (busy). */
export const ACTIVE_JOB_STATUSES: JobStatus[] = ['accepted', 'en_route', 'arrived', 'in_progress', 'pending_completion'];
/** Customer and technician can chat while the technician is on the job. */
export const CHAT_OPEN_STATUSES: JobStatus[] = ACTIVE_JOB_STATUSES;

export interface CreateJobInput {
  serviceId: string;
  deliveryMode: 'onsite' | 'remote';
  title?: string;
  description?: string;
  /** Where the customer is right now: decides the market (local techs, local price, local currency). */
  lat: number;
  lng: number;
  /** ISO country code from the phone's reverse geocoding, used when the city has no market of its own. */
  countryCode?: string;
  /** Province/state code from the phone (e.g. QC, ON, CA), used for sales tax outside our city markets. */
  regionCode?: string;
  /** Request on behalf of a business the user is a contact person for; the invoice is addressed to the business. */
  organizationId?: string;
  addressText?: string;
  matchMode: 'auto' | 'customer_pick';
  aiSummary?: string;
  aiSelfHelpShown?: boolean;
  issueIds?: string[];
}

interface ServiceRow {
  id: string;
  category_id: string;
  name: string;
  price_cents: number | null;
  currency: string | null;
  delivery_modes: string[];
  required_skill_ids: string[];
}

export interface MarketRow {
  id: string;
  slug: string;
  name: string;
  kind: 'city' | 'country';
  country_code: string;
  region: string | null;
  currency: string;
}

@Injectable()
export class JobsService {
  constructor(
    @Inject(SQL) private readonly sql: Sql,
    @Inject(DISPATCH_CONFIG) private readonly cfg: DispatchConfig,
    @Inject(LegalService) private readonly legal: LegalService,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
  ) {}

  private async load(id: string): Promise<JobRow> {
    const [job] = await this.sql<JobRow[]>`
      select id, customer_id, assigned_technician_id, status, match_mode, delivery_mode, service_id, price_cents, currency,
             payment_status, title, description, category_id,
             required_skill_ids, address_text, extensions.st_y(location::extensions.geometry) as lat,
             extensions.st_x(location::extensions.geometry) as lng, offer_attempts,
             exists (select 1 from public.reviews r where r.job_id = jobs.id) as has_review, created_at, updated_at,
             completion_outcome, completion_notes, handback_count
      from public.jobs where id = ${id}::uuid`;
    if (!job) throw new NotFoundException('Job not found');
    return job;
  }

  private assertParty(job: JobRow, user: AuthUser) {
    if (user.role === 'admin') return;
    if (job.customer_id === user.id || job.assigned_technician_id === user.id) return;
    throw new NotFoundException('Job not found'); // don't reveal other people's jobs
  }

  async get(id: string, user: AuthUser) {
    const job = await this.load(id);
    this.assertParty(job, user);
    return job;
  }

  /** "What's going on?" choices for one service, each with suggested fixes, in the customer's language. */
  async issues(serviceId: string, lang: 'en' | 'fr' = 'en') {
    const fr = lang === 'fr';
    return this.sql`
      select i.id, case when ${fr} then coalesce(i.name_fr, i.name) else i.name end as name,
             coalesce((select json_agg(json_build_object('id', s.id,
                         'title', case when ${fr} then coalesce(s.title_fr, s.title) else s.title end,
                         'steps', case when ${fr} then coalesce(s.steps_fr, s.steps) else s.steps end) order by s.sort_order, s.created_at)
                       from public.issue_solutions s where s.issue_id = i.id), '[]'::json) as solutions
      from public.service_issues i
      where i.service_id = ${serviceId}::uuid and i.is_active
      order by i.sort_order, i.name`;
  }

  async supportContacts(): Promise<{ email: string | null; phone: string | null }> {
    const rows = await this.sql<{ key: string; value: unknown }[]>`select key, value from public.platform_settings where key in ('support_email', 'support_phone')`;
    const get = (k: string) => {
      const v = rows.find((r) => r.key === k)?.value;
      return typeof v === 'string' && v.trim() ? v.trim() : null;
    };
    return { email: get('support_email'), phone: get('support_phone') };
  }

  /** The customer's requests, newest first, with the technician's name once one is assigned. */
  async mine(user: AuthUser) {
    return this.sql`
      select j.id, j.status, j.title, j.delivery_mode, j.price_cents, j.currency, j.created_at, j.updated_at,
             p.full_name as technician_name,
             exists (select 1 from public.reviews r where r.job_id = j.id) as has_review
      from public.jobs j left join public.profiles p on p.id = j.assigned_technician_id
      where j.customer_id = ${user.id}::uuid and j.status <> 'draft'
      order by j.created_at desc limit 100`;
  }

  /**
   * What a customer may see about a technician before hiring: first name, intro, rating, jobs done, skills and recent
   * reviews. Only for a technician who is on this job's list (or assigned to it), never contact details.
   */
  async technicianProfile(jobId: string, techId: string, user: AuthUser) {
    const job = await this.load(jobId);
    if (job.customer_id !== user.id && user.role !== 'admin') throw new NotFoundException('Job not found');
    let candidate: { etaMinutes: number; distanceKm: number | null; matchScore: number } | null = null;
    if (job.assigned_technician_id !== techId) {
      const ranked = job.status === 'searching' ? await rankCandidates(this.sql, jobId, this.cfg) : [];
      const c = ranked.find((r) => r.technicianId === techId);
      if (!c) throw new NotFoundException('That technician is no longer available');
      candidate = { etaMinutes: c.etaMinutes, distanceKm: c.distanceMeters == null ? null : Math.round(c.distanceMeters / 100) / 10, matchScore: Math.round(c.score * 100) };
    }
    const [t] = await this.sql<{ name: string | null; avatar_url: string | null; bio: string | null; rating_avg: number | null; rating_count: number; jobs_completed: number; member_since: Date }[]>`
      select split_part(coalesce(p.full_name, ''), ' ', 1) as name, p.avatar_url, t.bio, t.rating_avg::float as rating_avg, t.rating_count,
             t.jobs_completed, t.created_at as member_since
      from public.technicians t join public.profiles p on p.id = t.id where t.id = ${techId}::uuid`;
    if (!t) throw new NotFoundException('Technician not found');
    const skills = await this.sql<{ name: string; proficiency: number }[]>`
      select k.name, ts.proficiency from public.technician_skills ts join public.skills k on k.id = ts.skill_id
      where ts.technician_id = ${techId}::uuid order by ts.proficiency desc, k.name limit 12`;
    const reviews = await this.sql<{ rating: number; comment: string | null; created_at: Date }[]>`
      select rating, comment, created_at from public.reviews where technician_id = ${techId}::uuid
      order by created_at desc limit 5`;
    return { technicianId: techId, ...t, skills, reviews, ...candidate };
  }

  async skills(lang: 'en' | 'fr' = 'en') {
    const fr = lang === 'fr';
    return this.sql`
      select c.id, c.slug, case when ${fr} then coalesce(c.name_fr, c.name) else c.name end as name,
             coalesce(json_agg(json_build_object('id', s.id, 'slug', s.slug,
                       'name', case when ${fr} then coalesce(s.name_fr, s.name) else s.name end) order by s.name)
                      filter (where s.id is not null), '[]') as skills
      from public.service_categories c left join public.skills s on s.category_id = c.id and s.is_active
      where c.is_active
      group by c.id order by c.sort_order, c.name`;
  }

  async resolveMarket(lat: number, lng: number, countryCode?: string): Promise<MarketRow | null> {
    const [m] = await this.sql<MarketRow[]>`
      select id, slug, name, kind, country_code, region, currency
      from public.resolve_market(${lat}, ${lng}, ${countryCode ?? null}) where id is not null`;
    return m ?? null;
  }

  /**
   * The price list where the customer is right now: categories with the services that have a price in this market
   * (city price, else country price), in local currency. Empty when Eze-Tech doesn't operate there yet.
   */
  async catalog(lat: number, lng: number, countryCode?: string, regionCode?: string, lang: 'en' | 'fr' = 'en') {
    const fr = lang === 'fr';
    const market = await this.resolveMarket(lat, lng, countryCode);
    if (!market) return { market: null, categories: [], taxes: [] };
    const categories = await this.sql`
      select c.id, c.slug, case when ${fr} then coalesce(c.name_fr, c.name) else c.name end as name, c.icon,
             json_agg(json_build_object('id', s.id, 'slug', s.slug,
                       'name', case when ${fr} then coalesce(s.name_fr, s.name) else s.name end,
                       'description', case when ${fr} then coalesce(s.description_fr, s.description) else s.description end,
                       'priceCents', p.price_cents, 'currency', p.currency, 'deliveryModes', s.delivery_modes,
                       'estimatedMinutes', s.estimated_minutes) order by s.sort_order, s.name) as services
      from public.service_categories c
      join public.services s on s.category_id = c.id and s.is_active
      cross join lateral public.service_price(s.id, ${market.id}::uuid) p
      where c.is_active
      group by c.id
      order by c.sort_order, c.name`;
    // Which sales taxes are added on top here (e.g. GST + QST in Gatineau, HST in Ottawa).
    const taxes = await this.sql`select name, rate from public.compute_taxes(${market.country_code}, ${market.region ?? regionCode ?? null}, 10000)`;
    return { market, categories, taxes };
  }

  /** The price always comes from the admin's price list for the customer's current market, never from the app. */
  async create(user: AuthUser, input: CreateJobInput) {
    await this.legal.requireAccepted(user, 'customer');
    if (input.organizationId) {
      const [m] = await this.sql`select 1 from public.organization_members where organization_id = ${input.organizationId}::uuid
                                 and profile_id = ${user.id}::uuid and can_request`;
      if (!m) throw new ForbiddenException("You can't request support for this business");
    }
    const market = await this.resolveMarket(input.lat, input.lng, input.countryCode);
    if (!market) throw new BadRequestException("Eze Tech isn't available in this area yet");
    const [service] = await this.sql<ServiceRow[]>`
      select s.id, s.category_id, s.name, p.price_cents, p.currency, s.delivery_modes, s.required_skill_ids
      from public.services s left join lateral public.service_price(s.id, ${market.id}::uuid) p on true
      where s.id = ${input.serviceId}::uuid and s.is_active`;
    if (!service) throw new BadRequestException('That service is not available');
    if (service.price_cents == null) throw new BadRequestException(`That service isn't offered in ${market.name} yet`);
    if (!service.delivery_modes.includes(input.deliveryMode)) {
      throw new BadRequestException(`This service is not offered ${input.deliveryMode === 'remote' ? 'remotely' : 'on site'}`);
    }
    // Only keep issues that really belong to this service.
    const issueIds = input.issueIds?.length
      ? (await this.sql<{ id: string }[]>`select id from public.service_issues
           where service_id = ${service.id}::uuid and id = any(${input.issueIds}::uuid[])`).map((r) => r.id)
      : [];
    const [row] = await this.sql<{ id: string }[]>`
      insert into public.jobs (customer_id, organization_id, service_id, category_id, market_id, tax_country_code, tax_region_code,
                               title, description, required_skill_ids, delivery_mode, price_cents, currency, location, address_text, match_mode,
                               ai_summary, ai_self_help_shown, issue_ids)
      values (${user.id}::uuid, ${input.organizationId ?? null}::uuid, ${service.id}::uuid, ${service.category_id}::uuid, ${market.id}::uuid,
              ${market.country_code}, ${market.region ?? input.regionCode?.toUpperCase() ?? null}, ${input.title ?? service.name},
              ${input.description ?? null}, ${service.required_skill_ids}::uuid[], ${input.deliveryMode}::public.delivery_mode,
              ${service.price_cents}, ${service.currency!},
              extensions.st_setsrid(extensions.st_makepoint(${input.lng}, ${input.lat}), 4326)::extensions.geography,
              ${input.deliveryMode === 'onsite' ? (input.addressText ?? null) : null}, ${input.matchMode}::public.match_mode,
              ${input.aiSummary ?? null}, ${input.aiSelfHelpShown ?? false}, ${issueIds}::uuid[])
      returning id`;
    return this.load(row!.id);
  }

  /** Customer confirms the request (after the AI self-help step). Auto-match rings the first tech right away. */
  async submit(id: string, user: AuthUser) {
    const job = await this.load(id);
    if (job.customer_id !== user.id && user.role !== 'admin') throw new NotFoundException('Job not found');
    if (job.status !== 'draft') throw new ConflictException(`Job is ${job.status}`);
    // Card only: the total is held on the customer's card before any technician is rung.
    await this.payments.requireHold(id);
    await asActor(this.sql, user.id, (tx) => tx`update public.jobs set status = 'searching' where id = ${id}::uuid and status = 'draft'`);
    const outcome = job.match_mode === 'auto' ? await dispatchNext(this.sql, id, this.cfg) : { kind: 'customer_picks' as const };
    return { job: await this.load(id), dispatch: outcome.kind };
  }

  /** Nearby techs with rating, ETA and price, best match first, for the customer to choose from. */
  async candidates(id: string, user: AuthUser) {
    const job = await this.load(id);
    if (job.customer_id !== user.id && user.role !== 'admin') throw new NotFoundException('Job not found');
    if (job.status !== 'searching') return [];
    const ranked = await rankCandidates(this.sql, id, this.cfg);
    const ids = ranked.map((c) => c.technicianId);
    const photos = new Map(
      (await this.sql<{ id: string; avatar_url: string | null }[]>`select id, avatar_url from public.profiles where id = any(${ids}::uuid[])`)
        .map((r) => [r.id, r.avatar_url]),
    );
    return ranked.map((c) => ({
      technicianId: c.technicianId,
      name: c.fullName,
      avatarUrl: photos.get(c.technicianId) ?? null,
      etaMinutes: c.etaMinutes,
      distanceKm: c.distanceMeters == null ? null : Math.round(c.distanceMeters / 100) / 10,
      ratingAvg: c.ratingAvg,
      ratingCount: c.ratingCount,
      priceCents: job.price_cents,
      matchScore: Math.round(c.score * 100),
    }));
  }

  /** Customer picked a tech from the list: ring that tech for 30 seconds. */
  async pick(id: string, technicianId: string, user: AuthUser) {
    const job = await this.load(id);
    if (job.customer_id !== user.id && user.role !== 'admin') throw new NotFoundException('Job not found');
    if (job.status !== 'searching') throw new ConflictException(`Job is ${job.status}`);
    const ranked = await rankCandidates(this.sql, id, this.cfg);
    const idx = ranked.findIndex((c) => c.technicianId === technicianId);
    if (idx < 0) throw new BadRequestException('That technician is no longer available');
    const offer = await ringTechnician(this.sql, id, ranked[idx]!, idx + 1, this.cfg);
    if (!offer) throw new ConflictException('That technician just became busy, please pick another');
    return { offerId: offer.id, expiresAt: offer.expires_at };
  }

  async cancel(id: string, user: AuthUser, reason?: string) {
    const job = await this.load(id);
    this.assertParty(job, user);
    if (!canTransition(job.status, 'cancelled', user.role)) throw new ConflictException(`Job can't be cancelled while ${job.status}`);
    await asActor(this.sql, user.id, async (tx) => {
      const r = await tx`update public.jobs set status = 'cancelled', cancel_reason = ${reason ?? null}, cancelled_by = ${user.id}::uuid
                         where id = ${id}::uuid and status = ${job.status}::public.job_status`;
      if (r.count === 0) throw new ConflictException('Job changed, please refresh');
      if (user.role === 'technician') {
        await tx`update public.technicians set jobs_cancelled_by_tech = jobs_cancelled_by_tech + 1 where id = ${user.id}::uuid`;
      }
    });
    await this.payments.releaseQuietly(id); // nothing is charged for a cancelled job
    return this.load(id);
  }

  /**
   * The technician hands the job back (can't fix it, wrong skills, can't get there...). The job goes back to
   * searching with the same card hold and the next technician gets it. Inside the review window after accepting
   * (platform setting technician_review_minutes) it doesn't count against the technician.
   */
  async handBack(id: string, user: AuthUser, reason: HandBackReason, note?: string) {
    const job = await this.load(id);
    if (job.assigned_technician_id !== user.id) throw new NotFoundException('Job not found');
    if (!HANDBACK_FROM.includes(job.status)) throw new ConflictException("You can't hand back a job once the work has started");
    const result = await asActor(this.sql, user.id, async (tx) => {
      const [w] = await tx<{ within: boolean }[]>`
        select coalesce(accepted_at + make_interval(mins => coalesce(public.setting_text('technician_review_minutes')::int, 10)) > now(), true) as within
        from public.jobs where id = ${id}::uuid`;
      const within = w?.within ?? true;
      const r = await tx`update public.jobs set status = 'searching', assigned_technician_id = null, handback_count = handback_count + 1
                         where id = ${id}::uuid and status = ${job.status}::public.job_status and assigned_technician_id = ${user.id}::uuid`;
      if (r.count === 0) throw new ConflictException('Job changed, please refresh');
      await tx`insert into public.job_handbacks (job_id, technician_id, from_status, reason, note, within_review)
               values (${id}::uuid, ${user.id}::uuid, ${job.status}::public.job_status, ${reason}, ${note ?? null}, ${within})`;
      if (!within) await tx`update public.technicians set jobs_cancelled_by_tech = jobs_cancelled_by_tech + 1 where id = ${user.id}::uuid`;
      return { handedBack: true, countedAsCancel: !within };
    });
    return result;
  }

  /** True when either person on the job blocked the other. */
  private async isBlocked(job: JobRow): Promise<boolean> {
    const rows = await this.sql`
      select 1 from public.user_blocks
      where (blocker_id = ${job.customer_id}::uuid and blocked_id = ${job.assigned_technician_id}::uuid)
         or (blocker_id = ${job.assigned_technician_id}::uuid and blocked_id = ${job.customer_id}::uuid)`;
    return rows.length > 0;
  }

  /** Chat messages on a job, oldest first. Each says whether it's mine so the app can align it. */
  async messages(id: string, user: AuthUser, after = 0) {
    const job = await this.load(id);
    this.assertParty(job, user);
    const rows = await this.sql<{ id: number; sender_id: string; body: string; created_at: Date; sender_role: string }[]>`
      select m.id::int as id, m.sender_id, m.body, m.created_at,
             case when m.sender_id = ${job.customer_id}::uuid then 'customer' else 'technician' end as sender_role
      from public.job_messages m
      where m.job_id = ${id}::uuid and m.id > ${after}
      order by m.id limit 200`;
    return {
      canSend: user.role !== 'admin' && CHAT_OPEN_STATUSES.includes(job.status) && job.assigned_technician_id !== null && !(await this.isBlocked(job)),
      messages: rows.map((m) => ({ ...m, mine: m.sender_id === user.id })),
    };
  }

  async sendMessage(id: string, user: AuthUser, body: string) {
    const job = await this.load(id);
    this.assertParty(job, user);
    if (user.role === 'admin') throw new ForbiddenException('Admins can read the chat but not post in it');
    if (!job.assigned_technician_id || !CHAT_OPEN_STATUSES.includes(job.status)) {
      throw new ConflictException('Chat is open while a technician is on the job');
    }
    if (await this.isBlocked(job)) throw new ForbiddenException('Chat is closed for this job.');
    if (isAbusive(body)) throw new BadRequestException('Please keep it respectful. Threats, slurs and sexual messages are not allowed.');
    const [m] = await this.sql<{ id: number; created_at: Date }[]>`
      insert into public.job_messages (job_id, sender_id, body) values (${id}::uuid, ${user.id}::uuid, ${body})
      returning id::int as id, created_at`;
    return { id: m!.id, sender_id: user.id, body, created_at: m!.created_at, mine: true,
             sender_role: job.customer_id === user.id ? 'customer' : 'technician' };
  }

  /** Progress the job (tech: en_route/arrived/in_progress/pending_completion; customer: completed or reopen). */
  async setStatus(id: string, to: JobStatus, user: AuthUser) {
    const job = await this.load(id);
    this.assertParty(job, user);
    const role = user.role === 'admin' ? 'admin' : job.customer_id === user.id ? 'customer' : 'technician';
    if (to === 'cancelled') throw new BadRequestException('Use the cancel endpoint');
    if (!canTransition(job.status, to, role)) throw new ForbiddenException(`Can't move job from ${job.status} to ${to}`);
    // Remote support has no drive: accepted goes straight to in_progress. On-site jobs go through en_route/arrived.
    if (job.status === 'accepted' && to === 'in_progress' && job.delivery_mode !== 'remote') {
      throw new ForbiddenException('Mark yourself on the way and arrived first');
    }
    if (job.delivery_mode === 'remote' && (to === 'en_route' || to === 'arrived')) {
      throw new ForbiddenException('Remote jobs have no visit');
    }
    await asActor(this.sql, user.id, async (tx) => {
      const r = await tx`update public.jobs set status = ${to}::public.job_status
                         where id = ${id}::uuid and status = ${job.status}::public.job_status`;
      if (r.count === 0) throw new ConflictException('Job changed, please refresh');
    });
    if (to === 'completed') await this.payments.afterCompleted(id); // charge the card, then pay the technician
    return this.load(id);
  }

  /**
   * What the customer sees about their technician: name, rating, and while they're driving over, distance and ETA.
   * The exact position is only shared on-site jobs between accept and arrival.
   */
  async tracking(id: string, user: AuthUser) {
    const job = await this.load(id);
    if (job.customer_id !== user.id && user.role !== 'admin') throw new NotFoundException('Job not found');
    if (!job.assigned_technician_id) return { technician: null, live: null };
    const [t] = await this.sql<{
      full_name: string | null; avatar_url: string | null; rating_avg: string | null; rating_count: number; jobs_completed: number;
      lat: number | null; lng: number | null; distance_m: number | null; last_location_at: Date | null;
    }[]>`
      select p.full_name, p.avatar_url, t.rating_avg, t.rating_count, t.jobs_completed,
             extensions.st_y(t.last_location::extensions.geometry) as lat, extensions.st_x(t.last_location::extensions.geometry) as lng,
             extensions.st_distance(t.last_location, j.location) as distance_m, t.last_location_at
      from public.technicians t join public.profiles p on p.id = t.id join public.jobs j on j.id = ${id}::uuid
      where t.id = ${job.assigned_technician_id}::uuid`;
    if (!t) return { technician: null, live: null };
    const technician = {
      id: job.assigned_technician_id,
      // first name only, for privacy
      name: t.full_name?.split(' ')[0] ?? null,
      avatarUrl: t.avatar_url,
      ratingAvg: t.rating_avg == null ? null : Number(t.rating_avg),
      ratingCount: t.rating_count,
      jobsCompleted: t.jobs_completed,
    };
    const sharing = job.delivery_mode === 'onsite' && (job.status === 'accepted' || job.status === 'en_route') && t.lat != null;
    const live = sharing
      ? {
          lat: t.lat,
          lng: t.lng,
          distanceKm: t.distance_m == null ? null : Math.round(t.distance_m / 100) / 10,
          etaMinutes: t.distance_m == null ? null : estimateEtaMinutes(t.distance_m),
          updatedAt: t.last_location_at,
        }
      : null;
    return { technician, live };
  }

  /** The customer rates their technician once the job is done (one review per job). */
  async review(id: string, user: AuthUser, rating: number, comment?: string) {
    const job = await this.load(id);
    if (job.customer_id !== user.id) throw new NotFoundException('Job not found');
    if (!['completed', 'paid'].includes(job.status) || !job.assigned_technician_id) {
      throw new ConflictException('You can rate the technician once the job is complete');
    }
    if (comment && isAbusive(comment)) throw new BadRequestException('Please keep it respectful. Threats, slurs and sexual messages are not allowed.');
    await asActor(this.sql, user.id, async (tx) => {
      const r = await tx`insert into public.reviews (job_id, customer_id, technician_id, rating, comment)
                         values (${id}::uuid, ${user.id}::uuid, ${job.assigned_technician_id}::uuid, ${rating}, ${comment ?? null})
                         on conflict (job_id) do nothing`;
      if (r.count === 0) throw new ConflictException('You already rated this job');
      if (job.status === 'paid') await tx`update public.jobs set status = 'reviewed' where id = ${id}::uuid and status = 'paid'`;
    });
    return this.load(id);
  }
}
