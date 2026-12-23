import { catalogPing } from "@app/contracts";
import {
  connectBroker,
  createReadinessCheck,
  OutboxRelay,
  requireEnv,
  startEventConsumer,
} from "@app/shared";
import { Inject, Logger, Module, type OnApplicationShutdown } from "@nestjs/common";
import pg from "pg";
import type { Connection, Consumer } from "rabbitmq-client";
import { AccessModule } from "./access/access.module.ts";
import { AuthModule } from "./auth/auth.module.ts";
import { DatabaseModule } from "./database.module.ts";
import { HealthController, IS_READY } from "./health.controller.ts";
import { InvitationsModule } from "./invitations/invitations.module.ts";

const logger = new Logger("Infrastructure");
const logError = (error: unknown) => logger.error(error);

@Module({
  imports: [DatabaseModule, AuthModule, AccessModule, InvitationsModule],
  controllers: [HealthController],
  providers: [
    {
      provide: "BROKER",
      useFactory: () => connectBroker(requireEnv(["RABBITMQ_URL"]).RABBITMQ_URL, logError),
    },
    {
      provide: "EVENT_CONSUMER",
      inject: [pg.Pool, "BROKER"],
      useFactory: (pool: pg.Pool, broker: Connection) =>
        startEventConsumer({
          pool,
          broker,
          queue: "identity.events",
          // Being recorded as processed is all a ping has to do.
          handlers: { [catalogPing.shape.type.value]: async () => {} },
          onError: logError,
        }),
    },
    {
      provide: OutboxRelay,
      inject: [pg.Pool, "BROKER"],
      useFactory: (pool: pg.Pool, broker: Connection) => {
        const relay = new OutboxRelay(pool, broker, logError);
        relay.start();
        return relay;
      },
    },
    {
      provide: IS_READY,
      inject: [pg.Pool, "BROKER"],
      useFactory: (pool: pg.Pool, broker: Connection) => createReadinessCheck(pool, broker),
    },
  ],
})
export class AppModule implements OnApplicationShutdown {
  readonly #broker: Connection;
  readonly #consumer: Consumer;
  readonly #relay: OutboxRelay;

  constructor(
    @Inject("BROKER") broker: Connection,
    @Inject("EVENT_CONSUMER") consumer: Consumer,
    @Inject(OutboxRelay) relay: OutboxRelay,
  ) {
    this.#broker = broker;
    this.#consumer = consumer;
    this.#relay = relay;
  }

  async onApplicationShutdown() {
    await this.#consumer.close();
    await this.#relay.stop();
    await this.#broker.close();
  }
}
