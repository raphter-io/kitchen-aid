import { requireEnv } from "@app/shared";
import { Global, Inject, Logger, Module, type OnApplicationShutdown } from "@nestjs/common";
import pg from "pg";

@Global()
@Module({
  providers: [
    {
      provide: pg.Pool,
      useFactory: () => {
        const { DATABASE_URL } = requireEnv(["DATABASE_URL"]);
        const pool = new pg.Pool({ connectionString: DATABASE_URL });
        const logger = new Logger("Database");
        pool.on("error", (error) => logger.error(error));
        return pool;
      },
    },
  ],
  exports: [pg.Pool],
})
export class DatabaseModule implements OnApplicationShutdown {
  readonly #pool: pg.Pool;

  constructor(@Inject(pg.Pool) pool: pg.Pool) {
    this.#pool = pool;
  }

  async onApplicationShutdown() {
    await this.#pool.end();
  }
}
