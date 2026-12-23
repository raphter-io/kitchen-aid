import { Public, parseBody } from "@app/shared";
import { Body, Controller, Delete, Get, HttpCode, Inject, Post, Res } from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { z } from "zod";
import type { Origin } from "../security-log.ts";
import { AuthService } from "./auth.service.ts";
import {
  CurrentSession,
  clearSessionCookie,
  RequestOrigin,
  type Session,
  setSessionCookie,
} from "./session.guard.ts";
import { TwoFactorService } from "./two-factor.service.ts";

const password = z.string().min(1).max(128);
const code = z.string().min(6).max(30);
const signInRequest = z.strictObject({
  email: z.email().max(254),
  password,
  code: code.optional(),
});
const twoFactorRequest = z.strictObject({ password, code: code.optional() });
const codeRequest = z.strictObject({ code });

@Controller("v1")
export class AuthController {
  readonly #auth: AuthService;
  readonly #twoFactor: TwoFactorService;

  constructor(
    @Inject(AuthService) auth: AuthService,
    @Inject(TwoFactorService) twoFactor: TwoFactorService,
  ) {
    this.#auth = auth;
    this.#twoFactor = twoFactor;
  }

  @Public()
  @Post("sessions")
  async signIn(
    @Body() body: unknown,
    @RequestOrigin() origin: Origin,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { token, me } = await this.#auth.signIn(parseBody(signInRequest, body), origin);
    setSessionCookie(reply, token);
    return me;
  }

  @Delete("sessions/current")
  @HttpCode(204)
  async signOut(
    @CurrentSession() session: Session,
    @RequestOrigin() origin: Origin,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.#auth.signOut(session, origin);
    clearSessionCookie(reply);
  }

  @Get("me")
  me(@CurrentSession() session: Session) {
    return this.#auth.me(session.userId);
  }

  @Post("me/two-factor")
  startTwoFactor(
    @CurrentSession() session: Session,
    @Body() body: unknown,
    @RequestOrigin() origin: Origin,
  ) {
    return this.#twoFactor.start(session, parseBody(twoFactorRequest, body), origin);
  }

  @Post("me/two-factor/confirmation")
  @HttpCode(200)
  async confirmTwoFactor(
    @CurrentSession() session: Session,
    @Body() body: unknown,
    @RequestOrigin() origin: Origin,
  ) {
    const { code } = parseBody(codeRequest, body);
    return { recoveryCodes: await this.#twoFactor.confirm(session, code, origin) };
  }
}
