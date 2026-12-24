import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { LegalService } from '../legal/legal.controller.js';
import { parse } from '../common/zod.js';
import { RepeatAccountsService } from '../accounts/repeat-accounts.service.js';
import { HANDBACK_REASONS, JobsService } from '../jobs/jobs.service.js';

const Online = z.object({ online: z.boolean() });
const Location = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const POSTAL: Record<string, RegExp> = { CA: /^[A-Za-z]\d[A-Za-z] ?\d[A-Za-z]\d$/, US: /^\d{5}(-\d{4})?$/ };
/** Canada GST/HST: 9-digit business number + RT + 4 digits. Quebec QST: 10 digits + TQ + 4 digits. */
const GST_HST = /^\d{9}RT\d{4}$/;
const QST = /^\d{10}TQ\d{4}$/;
const taxNumber = z.string().transform((v) => v.toUpperCase().replace(/[\s-]/g, ''));
const HomeAddress = z.object({
  countryCode: z.enum(['CA', 'US']),
  regionCode: z.string().trim().toUpperCase().min(2).max(3),
  city: z.string().trim().min(2).max(120),
  street: z.string().trim().min(3).max(200),
  postalCode: z.string().trim().toUpperCase().max(12),
}).refine((a) => POSTAL[a.countryCode]!.test(a.postalCode), { message: 'Please check the postal or ZIP code' });
const Tax = z.object({
  registered: z.boolean(),
  gstHstNumber: taxNumber.optional(),
  qstNumber: taxNumber.optional(),
  businessName: z.string().trim().max(160).optional(),
})
  .refine((x) => !x.gstHstNumber || GST_HST.test(x.gstHstNumber), { message: 'Please check your GST/HST number (9 digits, RT, 4 digits)' })
  .refine((x) => !x.qstNumber || QST.test(x.qstNumber), { message: 'Please check your QST number (10 digits, TQ, 4 digits)' })
  .refine((x) => !x.registered || !!x.gstHstNumber, { message: 'Please enter your GST/HST number' });
const Profile = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().min(1).max(60).optional(),
  email: z.email().max(200).optional(),
  /** "I am 18 or older" */
  adultConfirmed: z.boolean().optional(),
  bio: z.string().trim().max(1000).optional(),
  offersOnsite: z.boolean(),
  offersRemote: z.boolean(),
  serviceRadiusKm: z.number().min(1).max(200),
  skills: z.array(z.object({ skillId: z.uuid(), proficiency: z.number().int().min(1).max(3) })).max(60),
  /** How the technician gets around (old sign-up "mode of transport"). */
  transportMode: z.enum(['car', 'motorcycle', 'bicycle', 'transit', 'walk']).nullable().optional(),
  vehicleText: z.string().trim().max(120).optional(),
  homeAddress: HomeAddress.optional(),
  tax: Tax.optional(),
})
  .refine((p) => p.offersOnsite || p.offersRemote, { message: 'Offer on-site visits, remote support, or both' })
  .refine((p) => !!p.fullName || (!!p.firstName && !!p.lastName), { message: 'Please enter your first and last name' })
  .refine((p) => !p.tax?.qstNumber || !p.homeAddress || p.homeAddress.regionCode === 'QC', { message: 'A QST number is only for Quebec' });
const Avatar = z.object({ storagePath: z.string().min(3).max(300) });
const DocumentInput = z.object({
  kind: z.enum(['government_id', 'certification', 'insurance', 'police_check', 'resume', 'drivers_licence', 'other']),
  /** Which government ID (passport, PR card, green card...). */
  idType: z.enum(['passport', 'citizenship_card', 'pr_card', 'work_permit', 'green_card', 'us_passport', 'ead_card', 'other']).optional(),
  side: z.enum(['front', 'back']).optional(),
  storagePath: z.string().min(3).max(300),
  fileName: z.string().max(200).optional(),
});
const JobsView = z.object({ view: z.enum(['active', 'done', 'cancelled']).default('active') });
const Report = z.object({
  outcome: z.enum(['repaired', 'not_repairable', 'upgraded', 'parts_needed', 'other']),
  notes: z.string().trim().max(1000).optional(),
}).refine((r) => r.outcome !== 'other' || (r.notes ?? '').length >= 3, { message: 'Please say what happened' });
const RateCustomer = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(500).optional() });
const ACTIVE = ['accepted', 'en_route', 'arrived', 'in_progress', 'pending_completion'];
const DONE = ['completed', 'paid', 'reviewed'];
const HandBack = z.object({ reason: z.enum(HANDBACK_REASONS), note: z.string().trim().max(500).optional() })
  .refine((h) => h.reason !== 'other' || (h.note ?? '').length >= 3, { message: 'Please say why' });
const Review = z.object({ note: z.string().trim().min(3).max(1000) });
const ListQuery = z.object({ status: z.enum(['pending_review', 'approved', 'suspended', 'rejected']).optional() });

@Controller('technicians')
export class TechniciansController {
  constructor(
    @Inject(SQL) private readonly sql: Sql,
    @Inject(LegalService) private readonly legal: LegalService,
    @Inject(JobsService) private readonly jobService: JobsService,
    @Inject(RepeatAccountsService) private readonly repeat: RepeatAccountsService,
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
      select o.id, o.job_id, o.expires_at, o.eta_minutes, o.distance_m, j.kind, j.title, j.description, j.ai_summary, j.address_text,
             j.delivery_mode, j.price_cents, j.currency,
             -- what the technician earns: their share of the pre-tax price (70%)
             round(j.price_cents * coalesce(public.setting_text('technician_share_percent')::numeric, 70) / 100)::int + j.tip_cents as payout_cents,
             -- a package: enough to decide, but no names, phones or unit numbers before accepting
             case when d.job_id is null then null else json_build_object(
               'dropoff_address', d.dropoff_address, 'distance_km', d.distance_km, 'size', d.size, 'weight_kg', d.weight_kg, 'category', d.category,
               'speed', d.speed, 'deliver_by', d.deliver_by, 'dropoff_method', d.dropoff_method, 'tip_cents', j.tip_cents) end as package
      from public.job_offers o join public.jobs j on j.id = o.job_id
      left join public.package_deliveries d on d.job_id = j.id
      where o.technician_id = ${user.id}::uuid and o.status = 'ringing' and o.expires_at > now()`;
    return o ?? null;
  }

  /** The job the technician is working on now, with what they need to get there. */
  @Get('me/jobs/active')
  @Roles('technician')
  async activeJob(@CurrentUser() user: AuthUser) {
    const [j] = await this.sql`
      select j.id, j.kind, j.status, j.title, j.description, j.ai_summary, j.delivery_mode, j.address_text, j.price_cents, j.currency,
             extensions.st_y(j.location::extensions.geometry) as lat, extensions.st_x(j.location::extensions.geometry) as lng,
             split_part(coalesce(p.full_name, ''), ' ', 1) as customer_first_name, o.legal_name as business_name,
             round(j.price_cents * coalesce(public.setting_text('technician_share_percent')::numeric, 70) / 100)::int + j.tip_cents as payout_cents,
             j.accepted_at,
             j.accepted_at + make_interval(mins => coalesce(public.setting_text('technician_review_minutes')::int, 10)) as review_until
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
                      round(j.price_cents * coalesce(public.setting_text('technician_share_percent')::numeric, 70) / 100)::int + j.tip_cents) as payout_cents,
             r.rating
      from public.jobs j
      left join public.invoices i on i.job_id = j.id
      left join public.reviews r on r.job_id = j.id
      where j.assigned_technician_id = ${user.id}::uuid and j.status in ('completed', 'paid', 'reviewed')
      order by j.completed_at desc nulls last
      limit 50`;
  }

  /** Home screen numbers: jobs done, jobs in progress, rating, and earnings (old "Home" page). */
  @Get('me/stats')
  @Roles('technician')
  async stats(@CurrentUser() user: AuthUser) {
    const [s] = await this.sql`
      with mine as (
        select j.status, j.completed_at, j.currency,
               coalesce(i.technician_payout_cents,
                        round(j.price_cents * coalesce(public.setting_text('technician_share_percent')::numeric, 70) / 100)::int + j.tip_cents) as payout_cents,
               coalesce(pay.transfer_status, 'none') as transfer_status
        from public.jobs j
        left join public.invoices i on i.job_id = j.id
        left join public.payments pay on pay.job_id = j.id
        where j.assigned_technician_id = ${user.id}::uuid)
      select count(*) filter (where status = any(${DONE}::public.job_status[]))::int as completed,
             count(*) filter (where status = any(${ACTIVE}::public.job_status[]))::int as active,
             coalesce(sum(payout_cents) filter (where status = any(${DONE}::public.job_status[]) and completed_at > now() - interval '7 days'), 0)::int as week_cents,
             coalesce(sum(payout_cents) filter (where status = any(${DONE}::public.job_status[]) and transfer_status = 'done'), 0)::int as paid_cents,
             coalesce(sum(payout_cents) filter (where status = any(${DONE}::public.job_status[]) and transfer_status <> 'done'), 0)::int as waiting_cents,
             (array_agg(currency order by completed_at desc nulls last))[1] as currency
      from mine`;
    const [t] = await this.sql`select t.rating_avg::float as rating_avg, t.rating_count, p.full_name, t.bio
                               from public.technicians t join public.profiles p using (id) where t.id = ${user.id}::uuid`;
    return { ...s, currency: s?.currency ?? 'cad', ...t };
  }

  /** My jobs: in progress, done, or cancelled (old "My jobs"). Done jobs say whether the payout was sent. */
  @Get('me/jobs')
  @Roles('technician')
  async jobs(@CurrentUser() user: AuthUser, @Query() query: unknown) {
    const { view } = parse(JobsView, query);
    const statuses = view === 'active' ? ACTIVE : view === 'done' ? DONE : ['cancelled', 'expired'];
    return this.sql`
      select j.id, j.kind, j.status, j.title, j.delivery_mode, j.currency, j.created_at, j.completed_at,
             split_part(coalesce(p.full_name, ''), ' ', 1) as customer_first_name,
             coalesce(i.technician_payout_cents,
                      round(j.price_cents * coalesce(public.setting_text('technician_share_percent')::numeric, 70) / 100)::int + j.tip_cents) as payout_cents,
             coalesce(pay.transfer_status, 'none') as transfer_status, r.rating
      from public.jobs j
      join public.profiles p on p.id = j.customer_id
      left join public.invoices i on i.job_id = j.id
      left join public.payments pay on pay.job_id = j.id
      left join public.reviews r on r.job_id = j.id
      where j.assigned_technician_id = ${user.id}::uuid and j.status = any(${statuses}::public.job_status[])
      order by coalesce(j.completed_at, j.accepted_at, j.created_at) desc
      limit 100`;
  }

  /** Everything about one of my jobs (old "Job view details"): service, what the customer ticked, notes, place, pay. */
  @Get('me/jobs/:id')
  @Roles('technician')
  async job(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query() query: unknown) {
    const fr = (query as { lang?: string })?.lang === 'fr';
    const [j] = await this.sql`
      select j.id, j.kind, j.status, j.title, j.description, j.ai_summary, j.delivery_mode, j.address_text, j.currency,
             extensions.st_y(j.location::extensions.geometry) as lat, extensions.st_x(j.location::extensions.geometry) as lng,
             split_part(coalesce(p.full_name, ''), ' ', 1) as customer_first_name, o.legal_name as business_name,
             round(j.price_cents * coalesce(public.setting_text('technician_share_percent')::numeric, 70) / 100)::int + j.tip_cents as payout_cents,
             j.accepted_at, j.completed_at, j.created_at, j.completion_outcome, j.completion_notes,
             j.accepted_at + make_interval(mins => coalesce(public.setting_text('technician_review_minutes')::int, 10)) as review_until,
             coalesce(pay.transfer_status, 'none') as transfer_status,
             coalesce((select json_agg(case when ${fr} then coalesce(si.name_fr, si.name) else si.name end order by si.sort_order)
                       from public.service_issues si where si.id = any(j.issue_ids)), '[]'::json) as issues,
             (select avg(cr.rating)::float from public.customer_ratings cr where cr.customer_id = j.customer_id) as customer_rating,
             (select count(*)::int from public.jobs x where x.customer_id = j.customer_id and x.status = any(${DONE}::public.job_status[])) as customer_jobs,
             (select cr.rating from public.customer_ratings cr where cr.job_id = j.id) as my_rating_of_customer,
             (select r.rating from public.reviews r where r.job_id = j.id) as customer_rating_of_me
      from public.jobs j
      join public.profiles p on p.id = j.customer_id
      left join public.organizations o on o.id = j.organization_id
      left join public.payments pay on pay.job_id = j.id
      where j.id = ${id}::uuid and j.assigned_technician_id = ${user.id}::uuid`;
    if (!j) throw new NotFoundException('Job not found');
    return j;
  }

  /** The finishing report (old "Report"): what happened. The customer sees it with the job. */
  @Post('me/jobs/:id/report')
  @Roles('technician')
  async report(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const r = parse(Report, body);
    const done = await this.sql`
      update public.jobs set completion_outcome = ${r.outcome}, completion_notes = ${r.notes || null}
      where id = ${id}::uuid and assigned_technician_id = ${user.id}::uuid
        and status in ('arrived', 'in_progress', 'pending_completion', 'completed', 'paid', 'reviewed')
      returning id`;
    if (done.length === 0) throw new ConflictException('You can send the report once the work has started');
    return { saved: true };
  }

  /** "I can't do this job": the job goes back to searching and the next technician gets it. */
  @Post('me/jobs/:id/hand-back')
  @Roles('technician')
  async handBack(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const h = parse(HandBack, body);
    return this.jobService.handBack(id, user, h.reason, h.note || undefined);
  }

  /** The technician rates the customer once the job is done (old "Rating"). Only admins see these. */
  @Post('me/jobs/:id/rate-customer')
  @Roles('technician')
  async rateCustomer(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const r = parse(RateCustomer, body);
    const rows = await this.sql`
      insert into public.customer_ratings (job_id, technician_id, customer_id, rating, comment)
      select j.id, j.assigned_technician_id, j.customer_id, ${r.rating}, ${r.comment || null}
      from public.jobs j
      where j.id = ${id}::uuid and j.assigned_technician_id = ${user.id}::uuid and j.status = any(${DONE}::public.job_status[])
      on conflict (job_id) do nothing
      returning job_id`;
    if (rows.length === 0) throw new ConflictException('You can rate the customer once, after the job is done');
    return { rated: true };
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

  // ---------- onboarding ----------

  /** Profile, skills, documents and review status, for the technician's own profile screen. */
  @Get('me/profile')
  @Roles('technician')
  async myProfile(@CurrentUser() user: AuthUser) {
    return this.profileOf(user.id);
  }

  @Put('me/profile')
  @Roles('technician')
  async saveProfile(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const p = parse(Profile, body);
    const fullName = p.firstName && p.lastName ? `${p.firstName} ${p.lastName}` : p.fullName!;
    const a = p.homeAddress;
    const tax = p.tax;
    if (tax?.qstNumber && !a) {
      const [cur] = await this.sql<{ r: string | null }[]>`select home_region_code as r from public.technicians where id = ${user.id}::uuid`;
      if (cur?.r !== 'QC') throw new BadRequestException('A QST number is only for Quebec');
    }
    await this.sql.begin(async (tx) => {
      await tx`update public.profiles set full_name = ${fullName},
                 first_name = ${p.firstName ?? tx`first_name`}, last_name = ${p.lastName ?? tx`last_name`},
                 email = ${p.email ?? tx`email`}
               where id = ${user.id}::uuid`;
      await tx`update public.technicians set bio = ${p.bio ?? null}, offers_onsite = ${p.offersOnsite}, offers_remote = ${p.offersRemote},
                 service_radius_km = ${p.serviceRadiusKm},
                 transport_mode = ${p.transportMode === undefined ? this.sql`transport_mode` : p.transportMode},
                 vehicle_text = ${p.vehicleText === undefined ? this.sql`vehicle_text` : p.vehicleText || null},
                 adult_confirmed_at = ${p.adultConfirmed === undefined ? tx`adult_confirmed_at` : p.adultConfirmed ? tx`coalesce(adult_confirmed_at, now())` : null}
               where id = ${user.id}::uuid`;
      if (a) {
        await tx`update public.technicians set home_country_code = ${a.countryCode}, home_region_code = ${a.regionCode}, home_city = ${a.city},
                   home_street = ${a.street}, home_postal_code = ${a.postalCode},
                   -- QST only applies in Quebec
                   qst_number = case when ${a.regionCode} = 'QC' then qst_number else null end
                 where id = ${user.id}::uuid`;
      }
      if (tax) {
        await tx`update public.technicians set tax_registered = ${tax.registered},
                   gst_hst_number = ${tax.registered ? (tax.gstHstNumber ?? null) : null},
                   qst_number = ${tax.registered ? (tax.qstNumber ?? null) : null},
                   business_name = ${tax.businessName || null}
                 where id = ${user.id}::uuid`;
      }
      // Skills the technician claims; an admin marks them verified when approving.
      const keep = p.skills.map((s) => s.skillId);
      await tx`delete from public.technician_skills where technician_id = ${user.id}::uuid and not (skill_id = any(${keep}::uuid[]))`;
      for (const s of p.skills) {
        await tx`insert into public.technician_skills (technician_id, skill_id, proficiency)
                 select ${user.id}::uuid, id, ${s.proficiency} from public.skills where id = ${s.skillId}::uuid and is_active
                 on conflict (technician_id, skill_id) do update set proficiency = excluded.proficiency`;
      }
    });
    await this.repeat.refreshProfile(user.id);
    return this.profileOf(user.id);
  }

  /**
   * The selfie / profile photo the app uploaded to the public 'avatars' bucket (in the technician's own folder).
   * Customers see it, and the review team compares it with the ID.
   */
  @Post('me/avatar')
  @Roles('technician')
  async setAvatar(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { storagePath } = parse(Avatar, body);
    if (storagePath.split('/')[0] !== user.id || storagePath.includes('..')) throw new BadRequestException('File must be in your own folder');
    const base = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
    const url = `${base}/storage/v1/object/public/avatars/${storagePath}`;
    await this.sql`update public.profiles set avatar_url = ${url} where id = ${user.id}::uuid`;
    return this.profileOf(user.id);
  }

  /** Record a file the app uploaded to the private storage bucket, in the technician's own folder. */
  @Post('me/documents')
  @Roles('technician')
  async addDocument(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const d = parse(DocumentInput, body);
    if (d.storagePath.split('/')[0] !== user.id || d.storagePath.includes('..')) throw new BadRequestException('File must be in your own folder');
    const [doc] = await this.sql`
      insert into public.technician_documents (technician_id, kind, storage_path, file_name, id_type, side)
      values (${user.id}::uuid, ${d.kind}, ${d.storagePath}, ${d.fileName ?? null},
              ${d.kind === 'government_id' ? (d.idType ?? null) : null}, ${d.side ?? null})
      on conflict (storage_path) do nothing
      returning id, kind, file_name, status, created_at, id_type, side`;
    if (!doc) throw new ConflictException('That file is already on your profile');
    return doc;
  }

  @Delete('me/documents/:docId')
  @Roles('technician')
  async removeDocument(@CurrentUser() user: AuthUser, @Param('docId', ParseUUIDPipe) docId: string) {
    const r = await this.sql`delete from public.technician_documents
                             where id = ${docId}::uuid and technician_id = ${user.id}::uuid and status <> 'accepted'
                             returning storage_path`;
    if (r.length === 0) throw new NotFoundException('Document not found, or already accepted');
    return { removed: true, storagePath: r[0]!.storage_path };
  }

  /** Documents every technician must provide (admin setting; Georges chose photo ID + police check, Dec 2026). */
  private async requiredDocs(): Promise<string[]> {
    const [r] = await this.sql<{ value: unknown }[]>`select value from public.platform_settings where key = 'technician_required_documents'`;
    return Array.isArray(r?.value) ? (r.value as string[]) : ['government_id', 'police_check'];
  }

  private missingDocs(p: { documents: { kind: string; status: string }[]; avatar_url?: string | null }, required: string[]) {
    const label: Record<string, string> = {
      government_id: 'a government ID showing you can work in Canada or the USA', police_check: 'a police background check',
      insurance: 'proof of liability insurance', certification: 'a certification', selfie: 'a selfie (profile photo)',
      resume: 'your resume',
    };
    const has = (k: string) => (k === 'selfie' ? !!p.avatar_url : p.documents.some((d) => d.kind === k && d.status !== 'rejected'));
    return required.filter((k) => !has(k)).map((k) => label[k] ?? k);
  }

  /**
   * Ask for review. Needs a name and at least one skill. Documents can follow later (Georges: technicians keep
   * completing their profile), but an admin can't approve until the required ones are in.
   */
  @Post('me/submit')
  @Roles('technician')
  async submit(@CurrentUser() user: AuthUser) {
    const p = await this.profileOf(user.id);
    const missing: string[] = [];
    if (!p.full_name || p.full_name.trim().length < 2) missing.push('your full name');
    if (p.skills.length === 0) missing.push('at least one skill');
    if (!p.adult_confirmed_at) missing.push('confirmation that you are 18 or older');
    if (missing.length) throw new BadRequestException(`Please add ${missing.join(', ')}`);
    if (p.status === 'approved') return p;
    if (p.status === 'suspended') throw new ConflictException('Your account is suspended. Please contact support.');
    await this.sql`update public.technicians set submitted_at = now(), status = 'pending_review' where id = ${user.id}::uuid`;
    return this.profileOf(user.id);
  }

  // ---------- admin review ----------

  @Get()
  @Roles('admin')
  async list(@Query() query: unknown) {
    const { status } = parse(ListQuery, query);
    const rows = await this.sql<{ id: string }[]>`
      select t.id from public.technicians t
      where ${status ?? null}::public.technician_status is null or t.status = ${status ?? null}::public.technician_status
      order by t.submitted_at desc nulls last, t.created_at desc limit 200`;
    return Promise.all(rows.map((r) => this.profileOf(r.id)));
  }

  @Post(':id/approve')
  @Roles('admin')
  async approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    const missing = this.missingDocs(await this.profileOf(id), await this.requiredDocs());
    if (missing.length) throw new ConflictException(`Can't approve yet: missing ${missing.join(', ')}`);
    if (await this.repeat.hasOpenMatch(id)) {
      throw new ConflictException("Can't approve yet: this may be the same person as a suspended account. Check Repeat accounts first.");
    }
    const r = await this.sql.begin(async (tx) => {
      const u = await tx`update public.technicians set status = 'approved', approved_at = now(), reviewed_at = now(),
                           reviewed_by = ${user.id}::uuid, review_note = null
                         where id = ${id}::uuid and status in ('pending_review', 'suspended', 'rejected')`;
      if (u.count === 0) return u;
      await tx`update public.technician_documents set status = 'accepted', reviewed_at = now(), reviewed_by = ${user.id}::uuid
               where technician_id = ${id}::uuid and status = 'submitted'`;
      await tx`update public.technician_skills set verified = true where technician_id = ${id}::uuid`;
      await tx`insert into public.audit_log (actor_id, action, entity, entity_id) values (${user.id}::uuid, 'approve', 'technician', ${id})`;
      return u;
    });
    if (r.count === 0) throw new NotFoundException();
    await this.repeat.unbanned(id);
    return { approved: true };
  }

  /** Reject (asks the tech to fix something and resubmit) or suspend (takes an approved tech offline). */
  @Post(':id/reject')
  @Roles('admin')
  async reject(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.setReview(id, user, 'rejected', parse(Review, body).note);
  }

  @Post(':id/suspend')
  @Roles('admin')
  async suspend(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.setReview(id, user, 'suspended', parse(Review, body).note);
  }

  private async setReview(id: string, user: AuthUser, status: 'rejected' | 'suspended', note: string) {
    const r = await this.sql`update public.technicians
      set status = ${status}::public.technician_status, is_online = false, review_note = ${note}, reviewed_at = now(), reviewed_by = ${user.id}::uuid
      where id = ${id}::uuid`;
    if (r.count === 0) throw new NotFoundException();
    await this.sql`insert into public.audit_log (actor_id, action, entity, entity_id, details)
                   values (${user.id}::uuid, ${status === 'rejected' ? 'reject' : 'suspend'}, 'technician', ${id}, ${this.sql.json({ note })})`;
    if (status === 'suspended') await this.repeat.banned(id);
    return this.profileOf(id);
  }

  private async profileOf(id: string) {
    const [t] = await this.sql<{
      id: string; status: string; full_name: string | null; phone: string | null; email: string | null; bio: string | null;
      offers_onsite: boolean; offers_remote: boolean; service_radius_km: string; submitted_at: Date | null; review_note: string | null;
      rating_avg: string | null; rating_count: number; jobs_completed: number; is_online: boolean; created_at: Date;
      transport_mode: string | null; vehicle_text: string | null; avatar_url: string | null; first_name: string | null; last_name: string | null;
      adult_confirmed_at: Date | null; home_country_code: string | null; home_region_code: string | null; home_city: string | null;
      home_street: string | null; home_postal_code: string | null; tax_registered: boolean; gst_hst_number: string | null;
      qst_number: string | null; business_name: string | null;
    }[]>`
      select t.id, t.status, p.full_name, p.phone, p.email, t.bio, t.offers_onsite, t.offers_remote, t.service_radius_km, t.transport_mode, t.vehicle_text,
             p.avatar_url, p.first_name, p.last_name, t.adult_confirmed_at, t.home_country_code, t.home_region_code, t.home_city,
             t.home_street, t.home_postal_code, t.tax_registered, t.gst_hst_number, t.qst_number, t.business_name,
             t.submitted_at, t.review_note, t.rating_avg, t.rating_count, t.jobs_completed, t.is_online, t.created_at
      from public.technicians t join public.profiles p on p.id = t.id where t.id = ${id}::uuid`;
    if (!t) throw new NotFoundException();
    const skills = await this.sql<{ skill_id: string; slug: string; name: string; category: string; proficiency: number; verified: boolean }[]>`
      select ts.skill_id, s.slug, s.name, c.name as category, ts.proficiency, ts.verified
      from public.technician_skills ts join public.skills s on s.id = ts.skill_id join public.service_categories c on c.id = s.category_id
      where ts.technician_id = ${id}::uuid order by c.sort_order, s.name`;
    const documents = await this.sql<{ id: string; kind: string; file_name: string | null; storage_path: string; status: string; reviewer_note: string | null; created_at: Date }[]>`
      select id, kind, file_name, storage_path, status, reviewer_note, created_at, id_type, side
      from public.technician_documents where technician_id = ${id}::uuid order by created_at desc`;
    const missing_documents = this.missingDocs({ documents, avatar_url: t.avatar_url }, await this.requiredDocs());
    return { ...t, service_radius_km: Number(t.service_radius_km), rating_avg: t.rating_avg == null ? null : Number(t.rating_avg), skills, documents, missing_documents };
  }
}
