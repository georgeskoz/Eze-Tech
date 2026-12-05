import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { asActor, dispatchNext, rankCandidates, ringTechnician, type DispatchConfig, type Sql } from '@eze/db';
import { canTransition, type JobStatus } from '@eze/shared';
import type { AuthUser } from '../auth/auth.guard.js';
import { DISPATCH_CONFIG, SQL } from '../common/tokens.js';

export interface JobRow {
  id: string;
  customer_id: string;
  assigned_technician_id: string | null;
  status: JobStatus;
  match_mode: 'auto' | 'customer_pick';
  title: string;
  description: string | null;
  category_id: string | null;
  required_skill_ids: string[];
  address_text: string | null;
  lat: number;
  lng: number;
  offer_attempts: number;
  created_at: Date;
  updated_at: Date;
}

export interface CreateJobInput {
  title: string;
  description?: string;
  categoryId?: string;
  requiredSkillIds: string[];
  lat: number;
  lng: number;
  addressText?: string;
  matchMode: 'auto' | 'customer_pick';
}

@Injectable()
export class JobsService {
  constructor(
    @Inject(SQL) private readonly sql: Sql,
    @Inject(DISPATCH_CONFIG) private readonly cfg: DispatchConfig,
  ) {}

  private async load(id: string): Promise<JobRow> {
    const [job] = await this.sql<JobRow[]>`
      select id, customer_id, assigned_technician_id, status, match_mode, title, description, category_id,
             required_skill_ids, address_text, extensions.st_y(location::extensions.geometry) as lat,
             extensions.st_x(location::extensions.geometry) as lng, offer_attempts, created_at, updated_at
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

  async create(user: AuthUser, input: CreateJobInput) {
    const [row] = await this.sql<{ id: string }[]>`
      insert into public.jobs (customer_id, title, description, category_id, required_skill_ids, location, address_text, match_mode)
      values (${user.id}::uuid, ${input.title}, ${input.description ?? null}, ${input.categoryId ?? null}::uuid,
              ${input.requiredSkillIds}::uuid[],
              extensions.st_setsrid(extensions.st_makepoint(${input.lng}, ${input.lat}), 4326)::extensions.geography,
              ${input.addressText ?? null}, ${input.matchMode}::public.match_mode)
      returning id`;
    return this.load(row!.id);
  }

  /** Customer confirms the request (after the AI self-help step). Auto-match rings the first tech right away. */
  async submit(id: string, user: AuthUser) {
    const job = await this.load(id);
    if (job.customer_id !== user.id && user.role !== 'admin') throw new NotFoundException('Job not found');
    if (job.status !== 'draft') throw new ConflictException(`Job is ${job.status}`);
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
    return ranked.map((c) => ({
      technicianId: c.technicianId,
      name: c.fullName,
      etaMinutes: c.etaMinutes,
      distanceKm: Math.round(c.distanceMeters / 100) / 10,
      ratingAvg: c.ratingAvg,
      ratingCount: c.ratingCount,
      hourlyRateCents: c.hourlyRateCents,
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
    return this.load(id);
  }

  /** Progress the job (tech: en_route/arrived/in_progress/pending_completion; customer: completed or reopen). */
  async setStatus(id: string, to: JobStatus, user: AuthUser) {
    const job = await this.load(id);
    this.assertParty(job, user);
    const role = user.role === 'admin' ? 'admin' : job.customer_id === user.id ? 'customer' : 'technician';
    if (to === 'cancelled') throw new BadRequestException('Use the cancel endpoint');
    if (!canTransition(job.status, to, role)) throw new ForbiddenException(`Can't move job from ${job.status} to ${to}`);
    await asActor(this.sql, user.id, async (tx) => {
      const r = await tx`update public.jobs set status = ${to}::public.job_status
                         where id = ${id}::uuid and status = ${job.status}::public.job_status`;
      if (r.count === 0) throw new ConflictException('Job changed, please refresh');
    });
    return this.load(id);
  }
}
