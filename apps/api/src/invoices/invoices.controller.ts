import { Controller, Get, Header, Inject, NotFoundException, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { CurrentUser, type AuthUser } from '../auth/auth.guard.js';
import { renderInvoiceHtml, type InvoiceRow } from '@eze/client';
import { SQL } from '../common/tokens.js';

@Controller()
export class InvoicesController {
  constructor(@Inject(SQL) private readonly sql: Sql) {}

  /** Invoices the user can see: their own, their business's (owners), or all (admins). */
  private async loadVisible(where: { id?: string; jobId?: string }, user: AuthUser): Promise<InvoiceRow> {
    const [inv] = await this.sql<InvoiceRow[]>`
      select i.* from public.invoices i
      where ${where.id ? this.sql`i.id = ${where.id}::uuid` : this.sql`i.job_id = ${where.jobId!}::uuid`}
        and (${user.role === 'admin'} or i.customer_id = ${user.id}::uuid
             or exists (select 1 from public.organization_members m where m.organization_id = i.organization_id
                        and m.profile_id = ${user.id}::uuid and m.role = 'owner'))`;
    if (!inv) throw new NotFoundException('Invoice not found');
    return inv;
  }

  @Get('invoices')
  mine(@CurrentUser() user: AuthUser) {
    return this.sql`
      select i.id, i.number, i.job_id, i.issued_at, i.currency, i.total_cents, i.status
      from public.invoices i
      where i.customer_id = ${user.id}::uuid
         or exists (select 1 from public.organization_members m where m.organization_id = i.organization_id
                    and m.profile_id = ${user.id}::uuid and m.role = 'owner')
      order by i.issued_at desc limit 200`;
  }

  @Get('jobs/:id/invoice')
  forJob(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.loadVisible({ jobId: id }, user).then(({ technician_payout_cents: _t, platform_fee_cents: _p, ...pub }) =>
      user.role === 'admin' ? { ...pub, technician_payout_cents: _t, platform_fee_cents: _p } : pub,
    );
  }

  @Get('invoices/:id/html')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'private, no-store')
  async html(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Query('lang') lang?: string) {
    return renderInvoiceHtml(await this.loadVisible({ id }, user), lang === 'fr' ? 'fr' : 'en');
  }
}
