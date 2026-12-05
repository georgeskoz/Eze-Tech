import { Body, Controller, Delete, Inject, Param, Post } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { parse } from '../common/zod.js';

const Register = z.object({
  token: z.string().min(10).max(300),
  platform: z.enum(['ios', 'android', 'web']),
  app: z.enum(['customer', 'technician']),
  /** The phone allows the full-screen / time-sensitive ring (technician app). */
  ringCapable: z.boolean().default(false),
});

/** Push tokens. A token moves to whoever signed in last on that phone. */
@Controller('devices')
export class DevicesController {
  constructor(@Inject(SQL) private readonly sql: Sql) {}

  @Post()
  async register(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    const d = parse(Register, body);
    if (d.app === 'technician' && user.role !== 'technician' && user.role !== 'admin') {
      return { registered: false };
    }
    await this.sql`
      insert into public.device_tokens (user_id, platform, token, app, ring_capable)
      values (${user.id}::uuid, ${d.platform}::public.device_platform, ${d.token}, ${d.app}, ${d.ringCapable})
      on conflict (token) do update
        set user_id = excluded.user_id, platform = excluded.platform, app = excluded.app,
            ring_capable = excluded.ring_capable, last_seen_at = now()`;
    return { registered: true };
  }

  @Delete(':token')
  async remove(@CurrentUser() user: AuthUser, @Param('token') token: string) {
    await this.sql`delete from public.device_tokens where token = ${token} and user_id = ${user.id}::uuid`;
    return { removed: true };
  }
}
