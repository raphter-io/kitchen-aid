import cookie from "@fastify/cookie";
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from "@nestjs/common";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import type { FastifyReply } from "fastify";

/** An expected refusal. `code` is part of the API contract. */
export class ApiError extends HttpException {
  constructor(status: number, code: string, message: string) {
    super({ code, message }, status);
  }
}

@Catch()
class ApiErrorFilter implements ExceptionFilter {
  readonly #logger = new Logger("Http");

  catch(error: unknown, host: ArgumentsHost) {
    const reply = host.switchToHttp().getResponse<FastifyReply>();
    if (error instanceof ApiError) {
      return reply.status(error.getStatus()).send(error.getResponse());
    }
    const status = statusOf(error);
    if (status < 500) {
      return reply.status(status).send({ code: "bad_request", message: "Request refused" });
    }
    if (status === 500) this.#logger.error(error);
    return reply.status(status).send({ code: "unavailable", message: "Try again later" });
  }
}

/** Fastify's own errors, such as invalid JSON, carry their status in `statusCode`. */
function statusOf(error: unknown): number {
  if (error instanceof HttpException) return error.getStatus();
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === "number" && status >= 400 ? status : 500;
}

/**
 * Only the gateway, which connects directly, is trusted to say where a request comes
 * from. Addresses further down the header may have been made up by the client.
 */
const trustProxy = (_address: string, hop: number) => hop === 0;

export const createAdapter = () => new FastifyAdapter({ trustProxy, bodyLimit: 100 * 1024 });

export async function configureApp(app: NestFastifyApplication): Promise<void> {
  await app.register(cookie);
  app.useGlobalFilters(new ApiErrorFilter());
}
