import { requireEnv } from "@app/shared";
import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { SecretBox } from "../secrets.ts";
import { AuthController } from "./auth.controller.ts";
import { AuthService } from "./auth.service.ts";
import { CredentialsService } from "./credentials.service.ts";
import { SessionGuard } from "./session.guard.ts";
import { TwoFactorService } from "./two-factor.service.ts";

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    CredentialsService,
    TwoFactorService,
    {
      provide: SecretBox,
      useFactory: () => new SecretBox(requireEnv(["TWO_FACTOR_SECRET"]).TWO_FACTOR_SECRET),
    },
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
  exports: [AuthService],
})
export class AuthModule {}
