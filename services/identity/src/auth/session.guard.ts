import { createHash } from "node:crypto";
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { FastifyRequest } from "fastify";
import pg from "pg";
import { ApiError } from "../http.ts";

/** `__Host-` makes browsers refuse the cookie from another domain or without HTTPS. */
export const SESSION_COOKIE = "__Host-session";

export interface Session {
  id: string;
  userId: string;
}

type SignedRequest = FastifyRequest & { session?: Session };

const IS_PUBLIC = "isPublic";

/** Every route needs a session unless it carries this. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const CurrentSession = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const { session } = context.switchToHttp().getRequest<SignedRequest>();
  if (!session) throw new Error("CurrentSession used on a public route");
  return session;
});

/** Only this hash is stored: reading the database does not give usable sessions. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest();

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
