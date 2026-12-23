import { ApiError, IS_PUBLIC } from "@app/shared";
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { FastifyReply, FastifyRequest } from "fastify";
import pg from "pg";
import { hashToken } from "../secrets.ts";
import type { Origin } from "../security-log.ts";
import { SESSION_DAYS } from "./auth.service.ts";

/** `__Host-` makes browsers refuse the cookie from another domain or without HTTPS. */
export const SESSION_COOKIE = "__Host-session";

export interface Session {
  id: string;
  userId: string;
}

type SignedRequest = FastifyRequest & { session?: Session };

export const CurrentSession = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const { session } = context.switchToHttp().getRequest<SignedRequest>();
  if (!session) throw new Error("CurrentSession used on a public route");
  return session;
});

export const RequestOrigin = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const request = context.switchToHttp().getRequest<FastifyRequest>();
  return { ip: request.ip, device: request.headers["user-agent"] } satisfies Origin;
});

const COOKIE = { path: "/", httpOnly: true, secure: true, sameSite: "strict" } as const;

export const setSessionCookie = (reply: FastifyReply, token: string) =>
  reply.setCookie(SESSION_COOKIE, token, { ...COOKIE, maxAge: SESSION_DAYS * 24 * 60 * 60 });

export const clearSessionCookie = (reply: FastifyReply) =>
  reply.clearCookie(SESSION_COOKIE, COOKIE);

@Injectable()
export class SessionGuard implements CanActivate {
  readonly #reflector: Reflector;
  readonly #pool: pg.Pool;

  constructor(@Inject(Reflector) reflector: Reflector, @Inject(pg.Pool) pool: pg.Pool) {
    this.#reflector = reflector;
    this.#pool = pool;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.#reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<SignedRequest>();
    const token = request.cookies[SESSION_COOKIE];
    const { rows } = token
      ? await this.#pool.query<{ session_id: string; user_id: string }>(
          "SELECT session_id, user_id FROM find_session($1)",
          [hashToken(token)],
        )
      : { rows: [] };
    const found = rows[0];
    if (!found) throw new ApiError(401, "not_signed_in", "A valid session is required");
    request.session = { id: found.session_id, userId: found.user_id };
    return true;
  }
}
