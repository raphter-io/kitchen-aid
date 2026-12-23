// For tests only: compares a running service with its OpenAPI contract.
import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse } from "yaml";

interface Answer {
  $ref?: string;
  content?: unknown;
}
type Paths = Record<string, Record<string, { responses: Record<string, Answer> }>>;

const escapePointer = (part: string) => part.replaceAll("~", "~0").replaceAll("/", "~1");

export function loadContract(service: "identity" | "catalog") {
  const file = new URL(`../openapi/${service}.yaml`, import.meta.url);
  const contract = parse(readFileSync(file, "utf8")) as { paths: Paths };
  const ajv = new Ajv2020({ strict: false });
  addFormats.default(ajv);
  ajv.addSchema(contract, "contract");

  const templates = Object.keys(contract.paths).map((path) => ({
    path,
    pattern: new RegExp(`^${path.replaceAll(".", "\\.").replaceAll(/\{\w+\}/g, "[^/]+")}$`),
  }));

  return {
    /** Every documented route, such as `GET /v1/items/{itemId}`. */
    routes: Object.entries(contract.paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`),
    ),

    /** Throws unless the contract documents this answer. */
    check(method: string, url: string, status: number, body: string): void {
      const call = `${method} ${url} answering ${status}`;
      const path = templates.find(({ pattern }) => pattern.test(url))?.path;
      const verb = method.toLowerCase();
      const answer = path && contract.paths[path]?.[verb]?.responses[status];
      if (!answer) throw new Error(`${call} is not in the contract`);
      if (!answer.$ref && !answer.content) {
        if (body) throw new Error(`${call} should have no body`);
        return;
      }
      const location = answer.$ref ?? `#/paths/${escapePointer(path)}/${verb}/responses/${status}`;
      const $ref = encodeURI(`contract${location}/content/application~1json/schema`);
      if (!ajv.validate({ $ref }, JSON.parse(body))) {
        throw new Error(`${call} does not match the contract: ${ajv.errorsText()}`);
      }
    },
  };
}
