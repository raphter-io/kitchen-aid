import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { loadContract } from "./testing.ts";

interface Request {
  name: string;
  request: { method: string; url: string };
}

const file = new URL("../postman/kitchen.postman_collection.json", import.meta.url);
const folders: { item: Request[] }[] = JSON.parse(readFileSync(file, "utf8")).item;
const requests = folders.flatMap((folder) => folder.item);
const routes = (["identity", "catalog"] as const).flatMap((service) =>
  loadContract(service).routes.map((route) => route.replace(" ", ` {{baseUrl}}/api/${service}`)),
);
const anonymous = (route: string) => route.replaceAll(/\{\w+\}(?!\})/g, "{}");

test.each(requests)("the Postman request « $name » is in a contract", ({ request }) => {
  const url = request.url.replace(/\?.*/, "").replaceAll(/(?<=\/)\{\{\w+\}\}/g, "{}");
  expect(routes.map(anonymous)).toContain(`${request.method} ${url}`);
});
