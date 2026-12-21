/**
 * The checkable statements of the specification, one per requirement.
 *
 * Identifiers, levels and wording match the suite this kit replaces, so a
 * report reads the same whichever tool produced it.
 */

export const Level = {
  /** A failure makes the implementation non-conformant. */
  MUST: "MUST",
  /** Reported, but does not fail the run: the spec permits a reasoned deviation. */
  SHOULD: "SHOULD",
} as const;

export type Level = (typeof Level)[keyof typeof Level];

export interface Requirement {
  readonly id: string;
  readonly level: Level;
  readonly summary: string;
  readonly reference: string;
}

const requirement = (
  id: string,
  level: Level,
  summary: string,
  reference: string,
): Requirement => ({ id, level, summary, reference });

export const REQUIREMENTS: readonly Requirement[] = [
  requirement(
    "LIP-REG-001", Level.MUST,
    "Sends `register` as the first message on a connection",
    "LIP §10 Agent Admission",
  ),
  requirement(
    "LIP-REG-002", Level.MUST,
    "The register payload carries an agent_id and validates",
    "LIP §10",
  ),
  requirement(
    "LIP-REG-003", Level.SHOULD,
    "Declares at least one capability when registering",
    "LIP §8 Capability Discovery",
  ),
  requirement(
    "LIP-VER-001", Level.MUST,
    "Every message carries a protocol_version",
    "LIP §13 Protocol Versioning",
  ),
  requirement(
    "LIP-MSG-001", Level.MUST,
    "Every message is a valid envelope",
    "LIP §10 Message Envelope",
  ),
  requirement(
    "LIP-MSG-002", Level.MUST,
    "Each payload matches the schema for its message type",
    "LIP §10",
  ),
  requirement(
    "LIP-MSG-003", Level.MUST,
    "Uses only performatives defined by the protocol",
    "LIP §10",
  ),
  requirement(
    "LIP-INT-001", Level.SHOULD,
    "Responds to a matching `intent` with an `offer`",
    "LIP §7 Semantic Matching",
  ),
  requirement(
    "LIP-EXE-001", Level.MUST,
    "Does not execute before receiving `execute`",
    "LIP §10, agent responsibilities",
  ),
  requirement(
    "LIP-EXE-002", Level.MUST,
    "Emits `complete` when execution ends",
    "LIP §10",
  ),
  requirement(
    "LIP-DIS-001", Level.MUST,
    "Stops work for a session on `dissolve`",
    "LIP §9 Contract Lifecycle",
  ),
  requirement(
    "LIP-ACK-001", Level.SHOULD,
    "Keeps serving when `registered` never arrives",
    "RFC 0001",
  ),
];

const byId = new Map(REQUIREMENTS.map((r) => [r.id, r]));

export function requirementById(id: string): Requirement {
  const found = byId.get(id);
  if (!found) throw new Error(`unknown requirement: ${id}`);
  return found;
}
