/**
 * The published JSON Schemas, loaded and compiled.
 *
 * Messages are judged against `spec/lip/schemas/` — the normative contract —
 * rather than against any implementation's models. The build copies that
 * directory next to the compiled code; point `dir` elsewhere to check against
 * another version of the specification.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import type { ErrorObject, ValidateFunction } from "ajv";

// ajv ships CommonJS; requiring it sidesteps the default-export mismatch an
// ESM import of a CJS module runs into under NodeNext.
const require = createRequire(import.meta.url);
const Ajv2020 = require("ajv/dist/2020").default as typeof import("ajv").default;

export interface SchemaSet {
  /** The protocol version the schemas describe (`x-lip-version`). */
  readonly version: string;
  /** Every performative the protocol defines, from `index.json`. */
  readonly messageTypes: readonly string[];
  /** Why `message` is not a valid envelope, or `null` if it is. */
  checkEnvelope(message: unknown): string | null;
  /** Why `payload` does not match its type's schema, or `null` if it does. */
  checkPayload(messageType: string, payload: unknown): string | null;
}

interface SchemaIndex {
  "x-lip-version": string;
  envelope: string;
  payloads: Record<string, string>;
}

const BUNDLED = new URL("./schemas/", import.meta.url);

function describe(errors: ErrorObject[] | null | undefined): string {
  return (errors ?? [])
    .slice(0, 2)
    .map((e) => `${e.instancePath || "/"} ${e.message ?? "is invalid"}`)
    .join("; ");
}

export function loadSchemas(dir: string | URL = BUNDLED): SchemaSet {
  const base =
    typeof dir === "string" ? pathToFileURL(`${resolve(dir)}/`) : dir;
  const read = (name: string): Record<string, unknown> =>
    JSON.parse(readFileSync(new URL(name, base), "utf8")) as Record<string, unknown>;

  const index = read("index.json") as unknown as SchemaIndex;

  // Not strict: the schemas carry `x-lip-version`, an annotation ajv would
  // otherwise reject as an unknown keyword.
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  const envelope = ajv.compile(read(index.envelope));
  const payloads = new Map<string, ValidateFunction>(
    Object.entries(index.payloads).map(([type, file]) => [type, ajv.compile(read(file))]),
  );

  return {
    version: index["x-lip-version"],
    messageTypes: [...payloads.keys()],
    checkEnvelope(message) {
      return envelope(message) ? null : describe(envelope.errors);
    },
    checkPayload(messageType, payload) {
      const validate = payloads.get(messageType);
      if (!validate) return `no schema for message type '${messageType}'`;
      return validate(payload) ? null : describe(validate.errors);
    },
  };
}
