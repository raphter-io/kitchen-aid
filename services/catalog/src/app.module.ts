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
import { CatalogModule } from "./catalog.module.ts";
import { DatabaseModule } from "./database.module.ts";
import { HealthController, IS_READY } from "./health.controller.ts";
import { replicaHandlers } from "./replicas.ts";

const logger = new Logger("Infrastructure");
const logError = (error: unknown) => logger.error(error);

@Module({
  imports: [DatabaseModule, AccessModule, CatalogModule],
  controllers: [HealthController],
  providers: [
    {
      provide: "BROKER",
      useFactory: () => connectBroker(requireEnv(["RABBITMQ_URL"]).RABBITMQ_URL, logError),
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
      provide: "EVENT_CONSUMER",
      inject: [pg.Pool, "BROKER"],
      useFactory: (pool: pg.Pool, broker: Connection) =>
        startEventConsumer({
          pool,
          broker,
          queue: "catalog.events",
          handlers: replicaHandlers,
          onError: logError,
        }),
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
  readonly #relay: OutboxRelay;
  readonly #consumer: Consumer;

  constructor(
    @Inject("BROKER") broker: Connection,
    @Inject(OutboxRelay) relay: OutboxRelay,
    @Inject("EVENT_CONSUMER") consumer: Consumer,
  ) {
    this.#broker = broker;
    this.#relay = relay;
    this.#consumer = consumer;
  }

  async onApplicationShutdown() {
    await this.#consumer.close();
    await this.#relay.stop();
    await this.#broker.close();
  }
}
