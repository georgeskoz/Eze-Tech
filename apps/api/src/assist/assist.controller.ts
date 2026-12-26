import { BadRequestException, Body, Controller, Get, HttpException, HttpStatus, Inject, Post } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, Public, Roles, type AuthUser } from '../auth/auth.guard.js';
import { AI_TRIAGE, SQL } from '../common/tokens.js';
import { parse } from '../common/zod.js';
import { JobsService } from '../jobs/jobs.service.js';
import { sanitize, TriageUnavailableError, type Triage, type TriageService } from './triage.js';

const TriageRequest = z.object({
  description: z.string().trim().min(10, 'Please describe the problem in a few words').max(2000),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  countryCode: z.string().length(2).optional(),
  language: z.enum(['en', 'fr']).default('en'),
});

/** Per-person limits so one account can't run up the AI bill. */
const LIMIT_PER_HOUR = Number(process.env.AI_LIMIT_PER_HOUR ?? 10);
const LIMIT_PER_DAY = Number(process.env.AI_LIMIT_PER_DAY ?? 30);

function unavailable() {
  return new HttpException({ statusCode: 503, code: 'AI_UNAVAILABLE', message: 'The AI helper is not available right now. You can still book a technician.' }, HttpStatus.SERVICE_UNAVAILABLE);
}

/**
 * AI helper shown before booking: suggests safe things to try, the matching service and on-site vs remote.
 * The customer's text goes to the AI provider (only after they agreed in the app) and is not logged or stored here (only the short summary, if they book).
 */
@Controller('assist')
export class AssistController {
  constructor(
    @Inject(SQL) private readonly sql: Sql,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(AI_TRIAGE) private readonly ai: Triage | null,
  ) {}

  /** Whether the helper is on, and which company's AI it uses: the app names it when asking permission. */
  @Get('info')
  @Public()
  info() {
    return { enabled: !!this.ai, provider: this.ai?.provider ?? null };
  }

  @Post('triage')
  @Roles('customer')
  async triage(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const input = parse(TriageRequest, body);
    if (!this.ai) throw unavailable();

    const [usage] = await this.sql<{ hour: number; day: number }[]>`
      select count(*) filter (where created_at > now() - interval '1 hour')::int as hour, count(*)::int as day
      from public.ai_requests where user_id = ${user.id}::uuid and created_at > now() - interval '1 day'`;
    if (usage!.hour >= LIMIT_PER_HOUR || usage!.day >= LIMIT_PER_DAY) {
      throw new HttpException({ statusCode: 429, code: 'AI_LIMIT', message: "You've used the AI helper a lot today. You can still book a technician." }, HttpStatus.TOO_MANY_REQUESTS);
    }

    const catalog = await this.jobs.catalog(input.lat, input.lng, input.countryCode);
    if (!catalog.market) throw new BadRequestException("Eze Tech isn't available in this area yet");
    type Svc = { id: string; slug: string; name: string; priceCents: number | null; currency: string | null; deliveryModes: ('onsite' | 'remote')[] };
    const offered = (catalog.categories as unknown as { name: string; services: Svc[] }[]).flatMap((c) =>
      c.services.filter((s) => s.priceCents != null).map((s) => ({ ...s, category: c.name })),
    );
    const services: TriageService[] = offered.map((s) => ({ slug: s.slug, name: s.name, category: s.category, deliveryModes: s.deliveryModes }));

    try {
      const { result, usage: u } = await this.ai.triage({ description: input.description, services, city: catalog.market.name, language: input.language });
      await this.sql`insert into public.ai_requests (user_id, model, input_tokens, output_tokens)
                     values (${user.id}::uuid, ${u.model}, ${u.inputTokens}, ${u.outputTokens})`;
      const clean = sanitize(result, services);
      const svc = offered.find((s) => s.slug === clean.service_slug);
      return {
        ...clean,
        service: svc ? { id: svc.id, slug: svc.slug, name: svc.name, priceCents: svc.priceCents, currency: svc.currency, deliveryModes: svc.deliveryModes } : null,
      };
    } catch (err) {
      await this.sql`insert into public.ai_requests (user_id, ok) values (${user.id}::uuid, false)`;
      if (err instanceof TriageUnavailableError || err instanceof Anthropic.APIError) {
        console.error(JSON.stringify({ evt: 'ai_triage_failed', reason: err instanceof Anthropic.APIError ? `http_${err.status}` : err.message }));
        throw unavailable();
      }
      throw err;
    }
  }
}
