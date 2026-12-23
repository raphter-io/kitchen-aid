import { useApiErrors } from "@app/shared";
import cookie from "@fastify/cookie";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";

export async function configureApp(app: NestFastifyApplication): Promise<void> {
  await app.register(cookie);
  useApiErrors(app);
}
