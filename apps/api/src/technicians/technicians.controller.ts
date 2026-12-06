import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { LegalService } from '../legal/legal.controller.js';
import { parse } from '../common/zod.js';

const Online = z.object({ online: z.boolean() });
const Location = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const Profile = z.object({
  fullName: z.string().trim().min(2).max(120),
  bio: z.string().trim().max(1000).optional(),
  offersOnsite: z.boolean(),
  offersRemote: z.boolean(),
  serviceRadiusKm: z.number().min(1).max(200),
  skills: z.array(z.object({ skillId: z.uuid(), proficiency: z.number().int().min(1).max(3) })).max(60),
}).refine((p) => p.offersOnsite || p.offersRemote, { message: 'Offer on-site visits, remote support, or both' });
const DocumentInput = z.object({
  kind: z.enum(['government_id', 'certification', 'insurance', 'police_check', 'resume', 'other']),
  storagePath: z.string().min(3).max(300),
  fileName: z.string().max(200).optional(),
});
const Review = z.object({ note: z.string().trim().min(3).max(1000) });
const ListQuery = z.object({ status: z.enum(['pending_review', 'approved', 'suspended', 'rejected']).optional() });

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
      select o.id, o.job_id, o.expires_at, o.eta_minutes, o.distance_m, j.title, j.description, j.ai_summary, j.address_text,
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
      select j.id, j.status, j.title, j.description, j.ai_summary, j.delivery_mode, j.address_text, j.price_cents, j.currency,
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
    await this.sql.begin(async (tx) => {
      await tx`update public.profiles set full_name = ${p.fullName} where id = ${user.id}::uuid`;
      await tx`update public.technicians set bio = ${p.bio ?? null}, offers_onsite = ${p.offersOnsite}, offers_remote = ${p.offersRemote},
                 service_radius_km = ${p.serviceRadiusKm} where id = ${user.id}::uuid`;
      // Skills the technician claims; an admin marks them verified when approving.
      const keep = p.skills.map((s) => s.skillId);
      await tx`delete from public.technician_skills where technician_id = ${user.id}::uuid and not (skill_id = any(${keep}::uuid[]))`;
      for (const s of p.skills) {
        await tx`insert into public.technician_skills (technician_id, skill_id, proficiency)
                 select ${user.id}::uuid, id, ${s.proficiency} from public.skills where id = ${s.skillId}::uuid and is_active
                 on conflict (technician_id, skill_id) do update set proficiency = excluded.proficiency`;
      }
    });
    return this.profileOf(user.id);
  }

  /** Record a file the app uploaded to the private storage bucket, in the technician's own folder. */
  @Post('me/documents')
  @Roles('technician')
  async addDocument(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const d = parse(DocumentInput, body);
    if (d.storagePath.split('/')[0] !== user.id || d.storagePath.includes('..')) throw new BadRequestException('File must be in your own folder');
    const [doc] = await this.sql`
      insert into public.technician_documents (technician_id, kind, storage_path, file_name)
      values (${user.id}::uuid, ${d.kind}, ${d.storagePath}, ${d.fileName ?? null})
      on conflict (storage_path) do nothing
      returning id, kind, file_name, status, created_at`;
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

  private missingDocs(p: { documents: { kind: string; status: string }[] }, required: string[]) {
    const label: Record<string, string> = {
      government_id: 'a government ID showing you can work in Canada or the USA', police_check: 'a police background check',
      insurance: 'proof of liability insurance', certification: 'a certification',
    };
    return required.filter((k) => !p.documents.some((d) => d.kind === k && d.status !== 'rejected')).map((k) => label[k] ?? k);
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
    return this.profileOf(id);
  }

  private async profileOf(id: string) {
    const [t] = await this.sql<{
      id: string; status: string; full_name: string | null; phone: string | null; email: string | null; bio: string | null;
      offers_onsite: boolean; offers_remote: boolean; service_radius_km: string; submitted_at: Date | null; review_note: string | null;
      rating_avg: string | null; rating_count: number; jobs_completed: number; is_online: boolean; created_at: Date;
    }[]>`
      select t.id, t.status, p.full_name, p.phone, p.email, t.bio, t.offers_onsite, t.offers_remote, t.service_radius_km,
             t.submitted_at, t.review_note, t.rating_avg, t.rating_count, t.jobs_completed, t.is_online, t.created_at
      from public.technicians t join public.profiles p on p.id = t.id where t.id = ${id}::uuid`;
    if (!t) throw new NotFoundException();
    const skills = await this.sql<{ skill_id: string; slug: string; name: string; category: string; proficiency: number; verified: boolean }[]>`
      select ts.skill_id, s.slug, s.name, c.name as category, ts.proficiency, ts.verified
      from public.technician_skills ts join public.skills s on s.id = ts.skill_id join public.service_categories c on c.id = s.category_id
      where ts.technician_id = ${id}::uuid order by c.sort_order, s.name`;
    const documents = await this.sql<{ id: string; kind: string; file_name: string | null; storage_path: string; status: string; reviewer_note: string | null; created_at: Date }[]>`
      select id, kind, file_name, storage_path, status, reviewer_note, created_at
      from public.technician_documents where technician_id = ${id}::uuid order by created_at desc`;
    const missing_documents = this.missingDocs({ documents }, await this.requiredDocs());
    return { ...t, service_radius_km: Number(t.service_radius_km), rating_avg: t.rating_avg == null ? null : Number(t.rating_avg), skills, documents, missing_documents };
  }
}
