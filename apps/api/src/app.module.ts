import { Controller, Get, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { createSql, dispatchConfigFromEnv, type Sql } from '@eze/db';
import { AuthGuard, Public } from './auth/auth.guard.js';
import { supabaseVerifier } from './auth/verifier.js';
import { AUTH_VERIFIER, DISPATCH_CONFIG, SQL, AI_TRIAGE, PAYMENTS } from './common/tokens.js';
import { CatalogController, JobsController } from './jobs/jobs.controller.js';
import { JobsService } from './jobs/jobs.service.js';
import { OffersController } from './offers/offers.controller.js';
import { TechniciansController } from './technicians/technicians.controller.js';
import { InvoicesController } from './invoices/invoices.controller.js';
import { LegalController, LegalService } from './legal/legal.controller.js';
import { OrganizationsController } from './organizations/organizations.controller.js';
import { DevicesController } from './devices/devices.controller.js';
import { AssistController } from './assist/assist.controller.js';
import { ClaudeTriage } from './assist/triage.js';
import { AdminController } from './admin/admin.controller.js';
import { DisputesController } from './disputes/disputes.controller.js';
import { MeController } from './me/me.controller.js';
import { PaymentsController } from './payments/payments.controller.js';
import { PaymentsService } from './payments/payments.service.js';
import { stripeGatewayFromEnv } from './payments/gateway.js';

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
  controllers: [HealthController, CatalogController, JobsController, OffersController, TechniciansController, InvoicesController, LegalController, OrganizationsController, DevicesController, AssistController, AdminController, DisputesController, MeController, PaymentsController],
  providers: [
    { provide: SQL, useFactory: () => createSql() },
    { provide: DISPATCH_CONFIG, useFactory: () => dispatchConfigFromEnv() },
    { provide: AUTH_VERIFIER, useFactory: () => supabaseVerifier() },
    // The AI helper is on when the server has Anthropic credentials (ANTHROPIC_API_KEY), off otherwise.
    { provide: AI_TRIAGE, useFactory: () => (process.env.ANTHROPIC_API_KEY ? new ClaudeTriage() : null) },
    // Card payments are on when the server has a Stripe secret key (STRIPE_SECRET_KEY), off otherwise.
    { provide: PAYMENTS, useFactory: () => stripeGatewayFromEnv() },
    PaymentsService,
    JobsService,
    LegalService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule implements OnApplicationShutdown {
  constructor(@Inject(SQL) private readonly sql: Sql) {}
  async onApplicationShutdown() {
    await this.sql.end({ timeout: 5 });
  }
}
