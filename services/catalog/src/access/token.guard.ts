import type { AccessTokenClaims } from "@app/contracts";
import { ApiError, bearerToken, IS_PUBLIC, type TokenVerifier } from "@app/shared";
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

export const TOKEN_VERIFIER = Symbol("TOKEN_VERIFIER");

type SignedRequest = FastifyRequest & { access?: AccessTokenClaims };

export const CurrentAccess = createParamDecorator((_: unknown, context: ExecutionContext) => {
  const { access } = context.switchToHttp().getRequest<SignedRequest>();
  if (!access) throw new Error("CurrentAccess used on a public route");
  return access;
});

const NEEDED = "neededPermissions";

/** Opens a route to whoever has one of these permissions. */
export const RequireOneOf = (first: string, ...others: string[]) =>
  SetMetadata(NEEDED, [first, ...others]);

/** Opens a route to anyone with a valid token, whatever it allows. */
export const AnyPermission = () => SetMetadata(NEEDED, []);

/** Every route needs an access token and says which permission, unless it is `@Public()`. */
@Injectable()
export class TokenGuard implements CanActivate {
  readonly #reflector: Reflector;
  readonly #verify: TokenVerifier;

  constructor(
    @Inject(Reflector) reflector: Reflector,
    @Inject(TOKEN_VERIFIER) verify: TokenVerifier,
  ) {
    this.#reflector = reflector;
    this.#verify = verify;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.#reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<SignedRequest>();
    const token = bearerToken(request.headers.authorization);
    const access = token && (await this.#verify(token));
    if (!access) {
      throw new ApiError(401, "invalid_access_token", "A valid access token is required");
    }
    const needed = this.#reflector.getAllAndOverride<string[]>(NEEDED, targets);
    if (!needed) throw new Error(`No permission declared on ${context.getHandler().name}`);
    if (needed.length > 0 && !needed.some((it) => access.permissions.includes(it))) {
      throw new ApiError(403, "forbidden", `Needs ${needed.join(" or ")}`);
    }
    request.access = access;
    return true;
  }
}
