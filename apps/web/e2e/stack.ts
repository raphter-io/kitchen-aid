import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const compose = fileURLToPath(new URL("../../../deploy/compose.yaml", import.meta.url));

function identity(args: string[], input = ""): string {
  const command = ["compose", "-f", compose, "exec", "-T", "identity", "node", ...args];
  return execFileSync("docker", command, { input, encoding: "utf8" }).trim();
}

export interface Owner {
  email: string;
  password: string;
}

/** Creates a restaurant and its chef, like on the day of the installation. */
export function createOwner(establishment: string): Owner {
  const id = crypto.randomUUID();
  const owner = { email: `e2e-${id}@example.com`, password: `e2e ${id}` };
  identity(["dist/create-owner.js", owner.email, "Camille", establishment], owner.password);
  return owner;
}

/** The code a phone would show, or the next one: a code only works once. */
export function phoneCode(secret: string, shift = 0): string {
  const script = `
    import { authenticatorCode } from "/app/dist/auth/totp.js";
    console.log(authenticatorCode(process.argv[1], Number(process.argv[2])));`;
  return identity(["--input-type=module", "-e", script, secret, String(shift)]);
}
