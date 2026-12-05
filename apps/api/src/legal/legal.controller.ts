import { Body, Controller, ForbiddenException, Get, Headers, Inject, Injectable, Post, Query } from '@nestjs/common';
import type { Sql } from '@eze/db';
import type { UserRole } from '@eze/shared';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { parse } from '../common/zod.js';

const Audience = z.object({ audience: z.enum(['customer', 'technician']), language: z.enum(['en', 'fr']).default('en') });
const Accept = z.object({ documentIds: z.array(z.uuid()).min(1).max(5) });

@Injectable()
export class LegalService {
  constructor(@Inject(SQL) private readonly sql: Sql) {}

  /** Throws unless the user accepted the current terms for their role and the privacy policy. */
  async requireAccepted(user: AuthUser, role: UserRole = user.role) {
    if (user.role === 'admin') return;
    const [r] = await this.sql<{ ok: boolean }[]>`select public.has_accepted_current_terms(${user.id}::uuid, ${role}::public.user_role) as ok`;
    if (!r?.ok) throw new ForbiddenException({ message: 'Please accept the terms and privacy policy first', code: 'TERMS_REQUIRED' });
  }
}

@Controller('legal')
export class LegalController {
  constructor(@Inject(SQL) private readonly sql: Sql) {}

  /** Current documents someone must accept: customer or technician terms, plus the privacy policy. */
  @Get('current')
  @Public()
  current(@Query() query: unknown) {
    const { audience, language } = parse(Audience, query);
    const kind = audience === 'technician' ? 'terms_technician' : 'terms_customer';
    return this.sql`
      select distinct on (kind) id, kind, language, version, title, url
      from public.legal_documents
      where is_current and kind in (${kind}, 'privacy')
      order by kind, (language = ${language}) desc`;
  }

  @Get('status')
  async status(@CurrentUser() user: AuthUser) {
    const [r] = await this.sql<{ ok: boolean }[]>`select public.has_accepted_current_terms(${user.id}::uuid, ${user.role}::public.user_role) as ok`;
    return { accepted: !!r?.ok };
  }

  @Post('accept')
  async accept(@CurrentUser() user: AuthUser, @Body() body: unknown, @Headers('user-agent') ua?: string) {
    const { documentIds } = parse(Accept, body);
    const rows = await this.sql`
      insert into public.legal_acceptances (profile_id, document_id, user_agent)
      select ${user.id}::uuid, d.id, ${ua?.slice(0, 300) ?? null}
      from public.legal_documents d where d.id = any (${documentIds}::uuid[]) and d.is_current
      on conflict do nothing
      returning document_id`;
    return { accepted: rows.length };
  }
}
