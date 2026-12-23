import { connectBroker, createReadinessCheck, OutboxRelay, requireEnv } from "@app/shared";
import { Inject, Logger, Module, type OnApplicationShutdown } from "@nestjs/common";
import pg from "pg";
import type { Connection } from "rabbitmq-client";
import { AccessModule } from "./access/access.module.ts";
import { HealthController, IS_READY } from "./health.controller.ts";

const env = requireEnv(["DATABASE_URL", "RABBITMQ_URL"]);
const logger = new Logger("Infrastructure");
const logError = (error: unknown) => logger.error(error);

@Module({
  imports: [AccessModule],
  controllers: [HealthController],
  providers: [
    {
      provide: pg.Pool,
      useFactory: () => {
        const pool = new pg.Pool({ connectionString: env.DATABASE_URL });
        // Not the error itself: pg attaches the whole connection to it.
        pool.on("error", (error) => logger.error(error.message, error.stack));
        return pool;
      },
    },
    { provide: "BROKER", useFactory: () => connectBroker(env.RABBITMQ_URL, logError) },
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
  readonly #pool: pg.Pool;
  readonly #broker: Connection;
  readonly #relay: OutboxRelay;

  constructor(
    @Inject(pg.Pool) pool: pg.Pool,
    @Inject("BROKER") broker: Connection,
    @Inject(OutboxRelay) relay: OutboxRelay,
  ) {
    this.#pool = pool;
    this.#broker = broker;
    this.#relay = relay;
  }

  async onApplicationShutdown() {
    await this.#relay.stop();
    await this.#broker.close();
    await this.#pool.end();
  }
}
