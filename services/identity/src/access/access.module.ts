import { requireEnv } from "@app/shared";
import { Module } from "@nestjs/common";
import { signingKey } from "../secrets.ts";
import { AccessController } from "./access.controller.ts";
import { AccessService } from "./access.service.ts";
import { AgentTokensService } from "./agent-tokens.service.ts";
import { TokenIssuer } from "./token-issuer.ts";

@Module({
  controllers: [AccessController],
  providers: [
    AccessService,
    AgentTokensService,
    {
      provide: TokenIssuer,
      useFactory: () => {
        const { TOKEN_SIGNING_SECRET } = requireEnv(["TOKEN_SIGNING_SECRET"]);
        return new TokenIssuer(signingKey(TOKEN_SIGNING_SECRET));
      },
    },
  ],
  exports: [AccessService],
})
export class AccessModule {}
