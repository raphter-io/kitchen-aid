import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
  SetMetadata,
} from "@nestjs/common";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import type { FastifyReply } from "fastify";
import type { z } from "zod";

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
 * Only our own proxies are trusted to say where a request comes from: the gateway, which
 * connects directly, and online the tunnel in front of it. `PROXY_HOPS` counts them.
 * Addresses further down the header may have been made up by the client.
 */
export function createAdapter(hops = Number(process.env.PROXY_HOPS ?? 1)) {
  if (!Number.isInteger(hops) || hops < 1) throw new Error("PROXY_HOPS must be 1 or more");
  const trustProxy = (_address: string, hop: number) => hop < hops;
  return new FastifyAdapter({ trustProxy, bodyLimit: 100 * 1024 });
}

/** Makes every refusal follow the `Error` schema of the contracts. */
export function useApiErrors(app: NestFastifyApplication): void {
  app.useGlobalFilters(new ApiErrorFilter());
}

export const IS_PUBLIC = "isPublic";

/** Guards refuse unidentified callers on every route that does not carry this. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Reads a request body, or refuses it naming the fields at fault, never their value. */
export function parseBody<Schema extends z.ZodType>(
  schema: Schema,
  body: unknown,
): z.infer<Schema> {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const fields = new Set(result.error.issues.map((issue) => issue.path.join(".") || "body"));
  throw new ApiError(400, "invalid_request", `Invalid: ${[...fields].join(", ")}`);
}

/** The token of an `Authorization: Bearer` header. */
export const bearerToken = (header: string | undefined) =>
  /^Bearer (\S+)$/i.exec(header ?? "")?.[1];
