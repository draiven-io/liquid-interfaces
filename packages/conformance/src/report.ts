import { Level, requirementById, type Requirement } from "./requirements.js";

export type Status = "PASS" | "FAIL" | "SKIP";

export interface CheckResult {
  readonly requirement: Requirement;
  readonly passed: boolean;
  readonly skipped: boolean;
  /** Why the check did not pass. Empty on a pass, so it never reads as a failure. */
  readonly detail: string;
}

export function statusOf(result: CheckResult): Status {
  if (result.skipped) return "SKIP";
  return result.passed ? "PASS" : "FAIL";
}

/** The report as JSON: the same shape `agbus conformance --json` produced. */
export interface ReportJson {
  protocol_version: string;
  agent_id: string;
  conformant: boolean;
  results: {
    id: string;
    level: Level;
    summary: string;
    reference: string;
    status: Status;
    detail: string;
  }[];
}

export class ConformanceReport {
  readonly results: CheckResult[] = [];
  agentId = "";

  constructor(readonly protocolVersion: string) {}

  record(id: string, passed: boolean, detail = ""): void {
    this.results.push({
      requirement: requirementById(id),
      passed,
      skipped: false,
      detail: passed ? "" : detail,
    });
  }

  skip(id: string, detail: string): void {
    this.results.push({ requirement: requirementById(id), passed: false, skipped: true, detail });
  }

  has(id: string): boolean {
    return this.results.some((r) => r.requirement.id === id);
  }

  /** MUST-level failures: what makes an implementation non-conformant. */
  get failures(): CheckResult[] {
    return this.results.filter(
      (r) => !r.passed && !r.skipped && r.requirement.level === Level.MUST,
    );
  }

  get warnings(): CheckResult[] {
    return this.results.filter(
      (r) => !r.passed && !r.skipped && r.requirement.level === Level.SHOULD,
    );
  }

  get isConformant(): boolean {
    return this.failures.length === 0;
  }

  toJSON(): ReportJson {
    return {
      protocol_version: this.protocolVersion,
      agent_id: this.agentId,
      conformant: this.isConformant,
      results: this.results.map((r) => ({
        id: r.requirement.id,
        level: r.requirement.level,
        summary: r.requirement.summary,
        reference: r.requirement.reference,
        status: statusOf(r),
        detail: r.detail,
      })),
    };
  }

  render(): string {
    const lines = [
      `LIP ${this.protocolVersion} conformance — agent ${this.agentId || "<unknown>"}`,
      "",
    ];
    for (const r of this.results) {
      const status = statusOf(r);
      lines.push(`  [${status.padEnd(4)}] ${r.requirement.id}  ${r.requirement.summary}`);
      if (r.detail && status !== "PASS") lines.push(`         ${r.detail}`);
    }
    lines.push("");
    lines.push(
      this.isConformant
        ? `CONFORMANT (${this.warnings.length} advisory warning(s))`
        : `NOT CONFORMANT — ${this.failures.length} MUST requirement(s) failed`,
    );
    return lines.join("\n");
  }
}
