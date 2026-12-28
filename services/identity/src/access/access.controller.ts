import { bearerToken, Public, parseBody } from "@app/shared";
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common";
import { z } from "zod";
import { CurrentSession, RequestOrigin, type Session } from "../auth/session.guard.ts";
import type { Origin } from "../security-log.ts";
import { AccessService } from "./access.service.ts";
import { AgentTokensService } from "./agent-tokens.service.ts";
import { TokenIssuer } from "./token-issuer.ts";

const agentTokenRequest = z.strictObject({
  agentName: z.string().trim().min(1).max(100),
  permissions: z.array(z.string()).min(1).max(100),
});

@Controller()
export class AccessController {
  readonly #access: AccessService;
  readonly #agents: AgentTokensService;
  readonly #issuer: TokenIssuer;

  constructor(
    @Inject(AccessService) access: AccessService,
    @Inject(AgentTokensService) agents: AgentTokensService,
    @Inject(TokenIssuer) issuer: TokenIssuer,
  ) {
    this.#access = access;
    this.#agents = agents;
    this.#issuer = issuer;
  }

  @Public()
  @Get(".well-known/jwks.json")
  publicKeys() {
    return this.#issuer.publicKeys();
  }

  @Post("v1/establishments/:establishmentId/access-tokens")
  async issueToUser(
    @CurrentSession() { userId }: Session,
    @Param("establishmentId", ParseUUIDPipe) establishment: string,
  ) {
    const permissions = await this.#access.permissionsOf(userId, establishment);
    return this.#issuer.issue({ sub: userId, actor: "user", establishment, permissions });
  }

  @Public()
  @Post("v1/agent/access-tokens")
  async issueToAgent(@Headers("authorization") authorization: string | undefined) {
    const agent = await this.#agents.identify(bearerToken(authorization));
    return this.#issuer.issue({
      sub: agent.id,
      actor: "agent",
      name: agent.agent_name,
      establishment: agent.establishment_id,
      permissions: agent.permissions,
    });
  }

  @Get("v1/establishments/:establishmentId/agent-tokens")
  listAgents(
    @CurrentSession() { userId }: Session,
    @Param("establishmentId", ParseUUIDPipe) establishmentId: string,
  ) {
    return this.#agents.list(userId, establishmentId);
  }

  @Post("v1/establishments/:establishmentId/agent-tokens")
  createAgent(
    @CurrentSession() { userId }: Session,
    @Param("establishmentId", ParseUUIDPipe) establishmentId: string,
    @Body() body: unknown,
    @RequestOrigin() origin: Origin,
  ) {
    const request = parseBody(agentTokenRequest, body);
    return this.#agents.create(userId, establishmentId, request, origin);
  }

  @Delete("v1/establishments/:establishmentId/agent-tokens/:agentTokenId")
  @HttpCode(204)
  async revokeAgent(
    @CurrentSession() { userId }: Session,
    @Param("establishmentId", ParseUUIDPipe) establishmentId: string,
    @Param("agentTokenId", ParseUUIDPipe) agentTokenId: string,
    @RequestOrigin() origin: Origin,
  ) {
    await this.#agents.revoke(userId, establishmentId, agentTokenId, origin);
  }
}
