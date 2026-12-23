import { Controller, Get, Inject, ServiceUnavailableException } from "@nestjs/common";

import { Public } from "./auth/session.guard.ts";

export const IS_READY = Symbol("IS_READY");

@Public()
@Controller()
export class HealthController {
  readonly #isReady: () => Promise<boolean>;

  constructor(@Inject(IS_READY) isReady: () => Promise<boolean>) {
    this.#isReady = isReady;
  }

  /** The process answers. Does not look at dependencies: restarting would not fix them. */
  @Get("health")
  health() {
    return { status: "ok" };
  }

  /** The service can work: its database and RabbitMQ answer. */
  @Get("ready")
  async ready() {
    if (!(await this.#isReady())) throw new ServiceUnavailableException();
    return { status: "ok" };
  }
}
