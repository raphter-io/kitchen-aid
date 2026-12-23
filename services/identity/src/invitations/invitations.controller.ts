import { Public, parseBody } from "@app/shared";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { z } from "zod";
import { AuthService } from "../auth/auth.service.ts";
import { newPassword } from "../auth/passwords.ts";
import {
  CurrentSession,
  RequestOrigin,
  type Session,
  setSessionCookie,
} from "../auth/session.guard.ts";
import type { Origin } from "../security-log.ts";
import { InvitationsService } from "./invitations.service.ts";

const token = z.string().min(1).max(100);
const invitationToken = z.strictObject({ token });
const acceptance = z.strictObject({
  token,
  displayName: z.string().trim().min(1).max(100),
  password: newPassword,
});
const invite = z.strictObject({ email: z.email().max(254), roleId: z.uuid() });

@Controller("v1")
export class InvitationsController {
  readonly #invitations: InvitationsService;
  readonly #auth: AuthService;

  constructor(
    @Inject(InvitationsService) invitations: InvitationsService,
    @Inject(AuthService) auth: AuthService,
  ) {
    this.#invitations = invitations;
    this.#auth = auth;
  }

  @Get("establishments/:establishmentId/roles")
  roles(
    @CurrentSession() { userId }: Session,
    @Param("establishmentId", ParseUUIDPipe) establishmentId: string,
  ) {
    return this.#invitations.roles(userId, establishmentId);
  }

  @Get("establishments/:establishmentId/invitations")
  list(
    @CurrentSession() { userId }: Session,
    @Param("establishmentId", ParseUUIDPipe) establishmentId: string,
  ) {
    return this.#invitations.list(userId, establishmentId);
  }

  @Post("establishments/:establishmentId/invitations")
  create(
    @CurrentSession() { userId }: Session,
    @Param("establishmentId", ParseUUIDPipe) establishmentId: string,
    @Body() body: unknown,
    @RequestOrigin() origin: Origin,
  ) {
    return this.#invitations.create(userId, establishmentId, parseBody(invite, body), origin);
  }

  @Delete("establishments/:establishmentId/invitations/:invitationId")
  @HttpCode(204)
  async revoke(
    @CurrentSession() { userId }: Session,
    @Param("establishmentId", ParseUUIDPipe) establishmentId: string,
    @Param("invitationId", ParseUUIDPipe) invitationId: string,
    @RequestOrigin() origin: Origin,
  ) {
    await this.#invitations.revoke(userId, establishmentId, invitationId, origin);
  }

  @Public()
  @Post("invitations/preview")
  @HttpCode(200)
  preview(@Body() body: unknown) {
    return this.#invitations.preview(parseBody(invitationToken, body).token);
  }

  @Public()
  @Post("invitations/acceptance")
  async acceptWithNewAccount(
    @Body() body: unknown,
    @RequestOrigin() origin: Origin,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const request = parseBody(acceptance, body);
    const userId = await this.#invitations.acceptWithNewAccount(request, origin);
    const { token, me } = await this.#auth.openSession(userId, origin);
    setSessionCookie(reply, token);
    return me;
  }

  @Post("me/memberships")
  async acceptWithAccount(
    @CurrentSession() { userId }: Session,
    @Body() body: unknown,
    @RequestOrigin() origin: Origin,
  ) {
    const { token } = parseBody(invitationToken, body);
    const { email } = await this.#auth.me(userId);
    await this.#invitations.acceptWithAccount(userId, email, token, origin);
    return this.#auth.me(userId);
  }
}
