import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { JOB_STATUSES } from '@eze/shared';
import { z } from 'zod';
import { CurrentUser, Public, Roles, type AuthUser } from '../auth/auth.guard.js';
import { parse } from '../common/zod.js';
import { JobsService } from './jobs.service.js';

const CreateJob = z.object({
  serviceId: z.uuid(),
  deliveryMode: z.enum(['onsite', 'remote']).default('onsite'),
  title: z.string().trim().min(3).max(140).optional(),
  description: z.string().trim().max(4000).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  countryCode: z.string().length(2).optional(),
  regionCode: z.string().max(10).optional(),
  organizationId: z.uuid().optional(),
  addressText: z.string().max(300).optional(),
  matchMode: z.enum(['auto', 'customer_pick']).default('customer_pick'),
  /** The AI helper's one-line summary for the technician, when the customer used it. */
  aiSummary: z.string().trim().max(500).optional(),
  aiSelfHelpShown: z.boolean().optional(),
  /** What the customer ticked on the "What's going on?" step (issues of this service). */
  issueIds: z.array(z.uuid()).max(20).optional(),
});
const Where = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  country: z.string().length(2).optional(),
  region: z.string().max(10).optional(),
  lang: z.enum(['en', 'fr']).default('en'),
});
const LangQuery = z.object({ lang: z.enum(['en', 'fr']).default('en') });
const Pick = z.object({ technicianId: z.uuid() });
const Cancel = z.object({ reason: z.string().max(500).optional() });
const Review = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1000).optional() });
const SetStatus = z.object({ status: z.enum(JOB_STATUSES) });
const SendMessage = z.object({ body: z.string().trim().min(1).max(2000) });
const MessagesQuery = z.object({ after: z.coerce.number().int().min(0).optional() });

@Controller()
export class CatalogController {
  constructor(@Inject(JobsService) private readonly jobs: JobsService) {}

  /**
   * Where am I and what does it cost here? Returns the market (city, or country fallback) for the phone's location and
   * the local price list. Public so the app can show the city and prices before sign-in.
   */
  @Get('catalog')
  @Public()
  catalog(@Query() query: unknown) {
    const { lat, lng, country, region, lang } = parse(Where, query);
    return this.jobs.catalog(lat, lng, country, region, lang);
  }

  /** "What's going on?" choices for a service, each with the suggested fixes to try first. */
  @Get('services/:id/issues')
  @Public()
  issues(@Param('id', ParseUUIDPipe) id: string, @Query() query: unknown) {
    return this.jobs.issues(id, parse(LangQuery, query).lang);
  }

  /** Eze-Tech's support email and phone for the "Contact us" screens (set by the admin; empty until known). */
  @Get('support')
  @Public()
  async support() {
    const rows = await this.jobs.supportContacts();
    return rows;
  }

  /** All active skills grouped by category, for the technician sign-up screen. */
  @Get('skills')
  @Public()
  skills(@Query() query: unknown) {
    return this.jobs.skills(parse(LangQuery, query).lang);
  }
}

@Controller('jobs')
export class JobsController {
  constructor(@Inject(JobsService) private readonly jobs: JobsService) {}

  @Post()
  @Roles('customer')
  create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.jobs.create(user, parse(CreateJob, body));
  }

  /** The customer's own requests, newest first (My jobs). */
  @Get('mine')
  @Roles('customer')
  mine(@CurrentUser() user: AuthUser) {
    return this.jobs.mine(user);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.jobs.get(id, user);
  }

  @Post(':id/submit')
  @Roles('customer')
  submit(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.jobs.submit(id, user);
  }

  @Get(':id/candidates')
  @Roles('customer')
  candidates(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.jobs.candidates(id, user);
  }

  /** A technician's profile as the customer sees it while choosing (only for technicians on this job's list). */
  @Get(':id/technicians/:techId')
  @Roles('customer')
  technician(@Param('id', ParseUUIDPipe) id: string, @Param('techId', ParseUUIDPipe) techId: string, @CurrentUser() user: AuthUser) {
    return this.jobs.technicianProfile(id, techId, user);
  }

  @Post(':id/pick')
  @Roles('customer')
  pick(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.jobs.pick(id, parse(Pick, body).technicianId, user);
  }

  @Post(':id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.jobs.cancel(id, user, parse(Cancel, body ?? {}).reason);
  }

  @Get(':id/tracking')
  @Roles('customer')
  tracking(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.jobs.tracking(id, user);
  }

  @Post(':id/review')
  @Roles('customer')
  review(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    const { rating, comment } = parse(Review, body);
    return this.jobs.review(id, user, rating, comment);
  }

  @Post(':id/status')
  setStatus(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.jobs.setStatus(id, parse(SetStatus, body).status, user);
  }

  /** Chat with the other person on the job. `after` = last message id the app has, to fetch only new ones. */
  @Get(':id/messages')
  messages(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Query() query: unknown) {
    return this.jobs.messages(id, user, parse(MessagesQuery, query).after);
  }

  @Post(':id/messages')
  @Roles('customer', 'technician')
  sendMessage(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.jobs.sendMessage(id, user, parse(SendMessage, body).body);
  }
}
