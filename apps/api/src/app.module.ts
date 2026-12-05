import { Controller, Get, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { createSql, dispatchConfigFromEnv, type Sql } from '@eze/db';
import { AuthGuard, Public } from './auth/auth.guard.js';
import { supabaseVerifier } from './auth/verifier.js';
import { AUTH_VERIFIER, DISPATCH_CONFIG, SQL } from './common/tokens.js';
import { CatalogController, JobsController } from './jobs/jobs.controller.js';
import { JobsService } from './jobs/jobs.service.js';
import { OffersController } from './offers/offers.controller.js';
import { TechniciansController } from './technicians/technicians.controller.js';

@Controller('health')
class HealthController {
  constructor(@Inject(SQL) private readonly sql: Sql) {}
  @Get()
  @Public()
  async health() {
    await this.sql`select 1`;
    return { ok: true };
  }
}

@Module({
  controllers: [HealthController, CatalogController, JobsController, OffersController, TechniciansController],
  providers: [
    { provide: SQL, useFactory: () => createSql() },
    { provide: DISPATCH_CONFIG, useFactory: () => dispatchConfigFromEnv() },
    { provide: AUTH_VERIFIER, useFactory: () => supabaseVerifier() },
    JobsService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule implements OnApplicationShutdown {
  constructor(@Inject(SQL) private readonly sql: Sql) {}
  async onApplicationShutdown() {
    await this.sql.end({ timeout: 5 });
  }
}
