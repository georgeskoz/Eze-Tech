import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { JOB_STATUSES } from '@eze/shared';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.guard.js';
import { parse } from '../common/zod.js';
import { JobsService } from './jobs.service.js';

const CreateJob = z.object({
  title: z.string().trim().min(3).max(140),
  description: z.string().trim().max(4000).optional(),
  categoryId: z.uuid().optional(),
  requiredSkillIds: z.array(z.uuid()).max(10).default([]),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  addressText: z.string().max(300).optional(),
  matchMode: z.enum(['auto', 'customer_pick']).default('customer_pick'),
});
const Pick = z.object({ technicianId: z.uuid() });
const Cancel = z.object({ reason: z.string().max(500).optional() });
const SetStatus = z.object({ status: z.enum(JOB_STATUSES) });

@Controller('jobs')
export class JobsController {
  constructor(@Inject(JobsService) private readonly jobs: JobsService) {}

  @Post()
  @Roles('customer')
  create(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.jobs.create(user, parse(CreateJob, body));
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

  @Post(':id/pick')
  @Roles('customer')
  pick(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.jobs.pick(id, parse(Pick, body).technicianId, user);
  }

  @Post(':id/cancel')
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.jobs.cancel(id, user, parse(Cancel, body ?? {}).reason);
  }

  @Post(':id/status')
  setStatus(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.jobs.setStatus(id, parse(SetStatus, body).status, user);
  }
}
