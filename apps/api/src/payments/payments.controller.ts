import { BadRequestException, Body, Controller, Get, Header, Headers, HttpCode, Inject, Param, ParseUUIDPipe, Post, Query, Req, type RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, Public, Roles, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { parse } from '../common/zod.js';
import { PaymentsService } from './payments.service.js';

const Setup = z.object({ country: z.enum(['CA', 'US']).default('CA') });
const AdminList = z.object({ view: z.enum(['attention', 'all']).default('attention') });

const page = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1.5rem;color:#1f2937;text-align:center}
h1{font-size:1.4rem}p{line-height:1.5}</style></head><body><h1>${title}</h1>${body}</body></html>`;

@Controller()
export class PaymentsController {
  constructor(
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(SQL) private readonly sql: Sql,
  ) {}

  // ---------- customer: card hold at booking ----------
  @Post('jobs/:id/payment')
  @Roles('customer')
  prepare(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.payments.prepare(id, user);
  }

  /** Called by the app right after Stripe's card form closes. */
  @Post('jobs/:id/payment/check')
  @Roles('customer')
  async check(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    await this.payments.summary(id, user); // ownership check
    return { status: this.payments.enabled ? await this.payments.refreshHold(id) : 'off' };
  }

  @Get('jobs/:id/payment')
  summary(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.payments.summary(id, user);
  }

  // ---------- technician: payout account ----------
  @Get('payouts')
  @Roles('technician')
  payoutStatus(@CurrentUser() user: AuthUser) {
    return this.payments.payoutStatus(user);
  }

  @Post('payouts/setup')
  @Roles('technician')
  payoutSetup(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.payments.payoutSetupLink(user, parse(Setup, body ?? {}).country);
  }

  @Post('payouts/dashboard')
  @Roles('technician')
  payoutDashboard(@CurrentUser() user: AuthUser) {
    return this.payments.payoutDashboardLink(user);
  }

  /** Where Stripe's payout setup page sends the technician back to (opened in their phone's browser). */
  @Get('payments/payouts/done')
  @Public()
  @Header('Content-Type', 'text/html; charset=utf-8')
  payoutDone() {
    return page('Thanks! / Merci!', `<p>You can close this page and go back to the Eze Tech Pro app.</p>
<p>Vous pouvez fermer cette page et retourner à l'application Eze Tech Pro.</p><p><a href="eze-tech-pro://payouts">Open the app / Ouvrir l'application</a></p>`);
  }

  @Get('payments/payouts/expired')
  @Public()
  @Header('Content-Type', 'text/html; charset=utf-8')
  payoutExpired() {
    return page('This link has expired / Ce lien a expiré', `<p>Go back to the Eze Tech Pro app and tap “Set up payouts” again.</p>
<p>Retournez à l'application Eze Tech Pro et touchez « Configurer les paiements » de nouveau.</p><p><a href="eze-tech-pro://payouts">Open the app / Ouvrir l'application</a></p>`);
  }

  // ---------- Stripe → us ----------
  @Post('payments/webhook')
  @Public()
  @HttpCode(200)
  async webhook(@Req() req: RawBodyRequest<Request>, @Headers('stripe-signature') signature: string | undefined) {
    if (!this.payments.enabled) throw new BadRequestException('Payments are off');
    if (!req.rawBody || !signature) throw new BadRequestException('Missing signature');
    try {
      return await this.payments.handleWebhook(req.rawBody, signature);
    } catch (e) {
      if ((e as { type?: string }).type === 'StripeSignatureVerificationError') throw new BadRequestException('Bad signature');
      throw e;
    }
  }

  // ---------- admin ----------
  /** Payments that need a person: failed charges, failed payouts or refunds, payouts waiting on the technician's setup. */
  @Get('admin/payments')
  @Roles('admin')
  async adminList(@Query() query: unknown) {
    const { view } = parse(AdminList, query);
    return this.sql`
      select p.job_id, j.title, j.status as job_status, p.status, p.amount_cents, p.tax_cents, p.currency, p.refunded_cents,
             p.transfer_status, p.transfer_amount_cents, p.transfer_reversed_cents, p.last_error, p.updated_at,
             cp.full_name as customer_name, tp.full_name as technician_name, t.payouts_ready
      from public.payments p
      join public.jobs j on j.id = p.job_id
      join public.profiles cp on cp.id = j.customer_id
      left join public.technicians t on t.id = coalesce(p.technician_id, j.assigned_technician_id)
      left join public.profiles tp on tp.id = t.id
      where ${view === 'all'} or p.status = 'failed' or p.transfer_status in ('failed', 'waiting') or p.last_error is not null
            or exists (select 1 from public.job_disputes d where d.job_id = p.job_id and d.refund_status = 'failed')
      order by p.updated_at desc limit 200`;
  }

  /** One payout Stripe refused: try it again now. */
  @Post('admin/payouts/:jobId/retry')
  @Roles('admin')
  retryPayout(@Param('jobId', ParseUUIDPipe) jobId: string) {
    return this.payments.retryPayout(jobId);
  }

  /** Retry everything that is waiting (also runs every minute on its own). */
  @Post('admin/payments/retry')
  @Roles('admin')
  retry() {
    return this.payments.reconcile();
  }
}
