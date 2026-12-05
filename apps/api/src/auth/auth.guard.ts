import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Sql } from '@eze/db';
import type { UserRole } from '@eze/shared';
import { AUTH_VERIFIER, SQL } from '../common/tokens.js';
import type { AuthVerifier } from './verifier.js';

export interface AuthUser {
  id: string;
  role: UserRole;
}

const ROLES_KEY = 'eze:roles';
const PUBLIC_KEY = 'eze:public';
/** Restrict a route to these roles (admins always pass). */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
export const Public = () => SetMetadata(PUBLIC_KEY, true);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AUTH_VERIFIER) private readonly verifier: AuthVerifier,
    @Inject(SQL) private readonly sql: Sql,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers?.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) throw new UnauthorizedException();

    let userId: string;
    try {
      userId = await this.verifier.verify(token);
    } catch {
      throw new UnauthorizedException();
    }
    // Role comes from our database, never from token claims the client could influence.
    const [profile] = await this.sql<{ role: UserRole; is_blocked: boolean }[]>`
      select role, is_blocked from public.profiles where id = ${userId}::uuid`;
    if (!profile || profile.is_blocked) throw new ForbiddenException('Account unavailable');
    req.user = { id: userId, role: profile.role } satisfies AuthUser;

    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES_KEY, targets);
    if (roles && profile.role !== 'admin' && !roles.includes(profile.role)) throw new ForbiddenException();
    return true;
  }
}
