import { Body, Controller, Delete, Get, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { ApiError } from "../http.ts";
import { AuthService, type Origin, SESSION_DAYS } from "./auth.service.ts";
import { CurrentSession, Public, SESSION_COOKIE, type Session } from "./session.guard.ts";

const signInRequest = z.strictObject({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});

const COOKIE = { path: "/", httpOnly: true, secure: true, sameSite: "strict" } as const;

const originOf = (request: FastifyRequest): Origin => ({
  ip: request.ip,
  device: request.headers["user-agent"],
});

@Controller("v1")
export class AuthController {
  readonly #auth: AuthService;

  constructor(@Inject(AuthService) auth: AuthService) {
    this.#auth = auth;
  }

  @Public()
  @Post("sessions")
  async signIn(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const parsed = signInRequest.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "invalid_request", "An email address and a password are required");
    }
    const { email, password } = parsed.data;
    const { token, me } = await this.#auth.signIn(email, password, originOf(request));
    reply.setCookie(SESSION_COOKIE, token, { ...COOKIE, maxAge: SESSION_DAYS * 24 * 60 * 60 });
    return me;
  }

  @Delete("sessions/current")
  @HttpCode(204)
  async signOut(
    @CurrentSession() session: Session,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.#auth.signOut(session, originOf(request));
    reply.clearCookie(SESSION_COOKIE, COOKIE);
  }

  @Get("me")
  me(@CurrentSession() session: Session) {
    return this.#auth.me(session.userId);
  }
}
