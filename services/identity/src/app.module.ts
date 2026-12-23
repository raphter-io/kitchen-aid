import { catalogPing } from "@app/contracts";
import { connectBroker, createReadinessCheck, requireEnv, startEventConsumer } from "@app/shared";
import { Inject, Logger, Module, type OnApplicationShutdown } from "@nestjs/common";
import pg from "pg";
import type { Connection, Consumer } from "rabbitmq-client";
import { HealthController, IS_READY } from "./health.controller.ts";

const env = requireEnv(["DATABASE_URL", "RABBITMQ_URL"]);
const logger = new Logger("Infrastructure");
const logError = (error: unknown) => logger.error(error);

@Module({
  controllers: [HealthController],
  providers: [
    {
      provide: pg.Pool,
      useFactory: () => {
        const pool = new pg.Pool({ connectionString: env.DATABASE_URL });
        pool.on("error", logError);
        return pool;
      },
    },
    { provide: "BROKER", useFactory: () => connectBroker(env.RABBITMQ_URL, logError) },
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
      provide: IS_READY,
      inject: [pg.Pool, "BROKER"],
      useFactory: (pool: pg.Pool, broker: Connection) => createReadinessCheck(pool, broker),
    },
  ],
})
export class AppModule implements OnApplicationShutdown {
  readonly #pool: pg.Pool;
  readonly #broker: Connection;
  readonly #consumer: Consumer;

  constructor(
    @Inject(pg.Pool) pool: pg.Pool,
    @Inject("BROKER") broker: Connection,
    @Inject("EVENT_CONSUMER") consumer: Consumer,
  ) {
    this.#pool = pool;
    this.#broker = broker;
    this.#consumer = consumer;
  }

  async onApplicationShutdown() {
    await this.#consumer.close();
    await this.#broker.close();
    await this.#pool.end();
  }
}
