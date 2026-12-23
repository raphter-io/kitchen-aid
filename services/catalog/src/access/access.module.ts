import type { AccessTokenClaims } from "@app/contracts";
import { createTokenVerifier, requireEnv } from "@app/shared";
import { Controller, Get, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { AnyPermission, CurrentAccess, TOKEN_VERIFIER, TokenGuard } from "./token.guard.ts";

@Controller("v1/access")
class AccessController {
  @AnyPermission()
  @Get()
  show(@CurrentAccess() { sub, actor, establishment, permissions }: AccessTokenClaims) {
    return { actor, actorId: sub, establishmentId: establishment, permissions };
  }
}

@Module({
  controllers: [AccessController],
  providers: [
    {
      provide: TOKEN_VERIFIER,
      useFactory: () => createTokenVerifier(requireEnv(["IDENTITY_KEYS_URL"]).IDENTITY_KEYS_URL),
    },
    { provide: APP_GUARD, useClass: TokenGuard },
  ],
})
export class AccessModule {}
