import "reflect-metadata";
import { createAdapter, useApiErrors } from "@app/shared";
import { ConsoleLogger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "./app.module.ts";

const app = await NestFactory.create<NestFastifyApplication>(AppModule, createAdapter(), {
  logger: new ConsoleLogger({ json: true }),
});
useApiErrors(app);
app.enableShutdownHooks();
await app.listen(Number(process.env.PORT ?? 3000), "0.0.0.0");
