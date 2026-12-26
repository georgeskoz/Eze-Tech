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
import { triageFromEnv } from './assist/triage.js';
import { AdminController } from './admin/admin.controller.js';
import { DisputesController } from './disputes/disputes.controller.js';
import { MeController } from './me/me.controller.js';
import { PaymentsController } from './payments/payments.controller.js';
import { PaymentsService } from './payments/payments.service.js';
import { stripeGatewayFromEnv } from './payments/gateway.js';
import { SupportCasesController } from './support/support-cases.controller.js';
import { PagesController } from './pages/pages.controller.js';
import { ChatSafetyController } from './jobs/chat-safety.controller.js';
import { AccountingController } from './accounting/accounting.controller.js';
import { RepeatAccountsController } from './accounts/repeat-accounts.controller.js';
import { RepeatAccountsService } from './accounts/repeat-accounts.service.js';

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
  controllers: [HealthController, CatalogController, JobsController, OffersController, TechniciansController, InvoicesController, LegalController, OrganizationsController, DevicesController, AssistController, AdminController, DisputesController, MeController, PaymentsController, RepeatAccountsController, SupportCasesController, AccountingController, PagesController, ChatSafetyController],
  providers: [
    { provide: SQL, useFactory: () => createSql() },
    { provide: DISPATCH_CONFIG, useFactory: () => dispatchConfigFromEnv() },
    { provide: AUTH_VERIFIER, useFactory: () => supabaseVerifier() },
    // The AI helper is on when the server has an AI key: GEMINI_API_KEY (Google) or ANTHROPIC_API_KEY (Claude). See AI_PROVIDER.
    { provide: AI_TRIAGE, useFactory: () => triageFromEnv() },
    // Card payments are on when the server has a Stripe secret key (STRIPE_SECRET_KEY), off otherwise.
    { provide: PAYMENTS, useFactory: () => stripeGatewayFromEnv() },
    PaymentsService,
    RepeatAccountsService,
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
