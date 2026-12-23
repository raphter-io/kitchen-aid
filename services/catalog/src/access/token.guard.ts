import type { AccessTokenClaims } from "@app/contracts";
import { ApiError, bearerToken, IS_PUBLIC, type TokenVerifier } from "@app/shared";
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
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

/** Every route needs an access token, unless it is marked `@Public()`. */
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
    if (!access)
      throw new ApiError(401, "invalid_access_token", "A valid access token is required");
    request.access = access;
    return true;
  }
}
