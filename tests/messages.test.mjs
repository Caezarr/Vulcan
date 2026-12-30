import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProtocol } from "../scripts/lib/protocol.mjs";
import { gateDecision, parseJsonl, validateFile, validateMessages } from "../scripts/validate-messages.mjs";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const { schemas } = loadProtocol(ROOT);

// Build a message from the CLAUDE.md example so fixtures always match the contract.
const make = (type, over = {}) => ({ ...structuredClone(schemas[type]), session: "s1", feature: "f", ...over });
const plan = (agents = ["backend", "frontend"]) => make("FEATURE_PLAN", { agents_needed: agents });
const impl = (agent) => make("IMPLEMENTATION_DONE", { agent, self_assessment: "pass" });
const review = (agent, verdict = "approved") => make("REVIEW_RESULT", { reviewer_for: agent, verdict, issues: [] });
const sec = (risk = 2, verdict = "approved") => make("SECURITY_RESULT", { risk_score: risk, verdict, findings: [] });
const ship = () => make("SHIP_DONE");
const run = (...msgs) => validateMessages(msgs.map((msg, i) => ({ line: i + 1, msg })), schemas);

describe("protocol extraction from CLAUDE.md", () => {
  it("finds all five message types with their example fields", () => {
    assert.deepEqual(Object.keys(schemas), [
      "FEATURE_PLAN",
      "IMPLEMENTATION_DONE",
      "REVIEW_RESULT",
      "SECURITY_RESULT",
      "SHIP_DONE",
    ]);
    assert.ok("agents_needed" in schemas.FEATURE_PLAN);
    assert.ok("risk_score" in schemas.SECURITY_RESULT);
  });
});

describe("gate decision (Phase 5)", () => {
  it("ships when every reviewer approves and risk < 7", () => {
    assert.deepEqual(gateDecision([{ reviewer_for: "api", verdict: "approved_with_notes" }], [{ verdict: "approved", risk_score: 6 }]), {
      ship: true,
      blockedBy: [],
    });
  });
  it("blocks on any reviewer verdict blocked", () => {
    assert.deepEqual(gateDecision([{ reviewer_for: "db", verdict: "blocked" }], []).blockedBy, ["reviewer-db"]);
  });
  it("blocks on security verdict blocked", () => {
    assert.equal(gateDecision([], [{ verdict: "blocked", risk_score: 1 }]).ship, false);
  });
  it("blocks on risk score ≥ 7 even if the verdict is approved", () => {
    assert.equal(gateDecision([], [{ verdict: "approved", risk_score: 7 }]).ship, false);
  });
});

describe("audit trail validation", () => {
  it("accepts a complete, gated run", () => {
    assert.deepEqual(run(plan(), impl("backend"), impl("frontend"), review("backend"), review("frontend"), sec(), ship()), []);
  });

  it("accepts a run that stopped at the gate (no SHIP_DONE)", () => {
    assert.deepEqual(run(plan(), impl("backend"), impl("frontend"), review("backend", "blocked"), review("frontend")), []);
  });

  it("flags SHIP_DONE after a blocked review", () => {
    const errors = run(plan(), impl("backend"), impl("frontend"), review("backend", "blocked"), review("frontend"), ship());
    assert.match(errors.join(), /SHIP_DONE despite a closed gate \(blocked by reviewer-backend\)/);
  });

  it("flags SHIP_DONE after a high security risk", () => {
    const errors = run(plan(), impl("backend"), impl("frontend"), review("backend"), review("frontend"), sec(8), ship());
    assert.match(errors.join(), /blocked by security-reviewer/);
  });

  it("flags SHIP_DONE before every expert was reviewed", () => {
    const errors = run(plan(), impl("backend"), impl("frontend"), review("backend"), ship());
    assert.match(errors.join(), /SHIP_DONE before review of: frontend/);
  });

  it("flags SHIP_DONE when an assigned expert never reported IMPLEMENTATION_DONE", () => {
    const errors = run(plan(), impl("backend"), review("backend"), review("frontend"), ship()).join("\n");
    assert.match(errors, /review started before experts reported: frontend/);
    assert.match(errors, /SHIP_DONE before implementation of: frontend/);
  });

  it("rejects non-array builder file lists instead of treating them as present", () => {
    const bad = impl("backend");
    bad.files_created = "oops.txt";
    bad.files_modified = null;
    const errors = run(plan(["backend"]), bad, review("backend"), ship()).join("\n");
    assert.match(errors, /IMPLEMENTATION_DONE "files_created" must be an array of strings/);
    assert.match(errors, /IMPLEMENTATION_DONE "files_modified" must be an array of strings/);
  });

  it("flags anything logged after SHIP_DONE", () => {
    const errors = run(plan(["backend"]), impl("backend"), review("backend"), ship(), review("backend", "blocked"), ship());
    assert.equal(errors.length, 2);
    assert.match(errors[0], /^line 5: REVIEW_RESULT after SHIP_DONE/);
    assert.match(errors[1], /^line 6: SHIP_DONE after SHIP_DONE/);
  });

  it("flags reviews that start before all experts reported", () => {
    const errors = run(plan(), impl("backend"), review("backend"), impl("frontend"));
    assert.match(errors.join("\n"), /review started before experts reported: frontend/);
    assert.match(errors.join("\n"), /after reviews started/);
  });

  it("flags work from agents the architect did not assign", () => {
    const errors = run(plan(["backend"]), impl("backend"), impl("db"));
    assert.match(errors.join(), /unassigned agent "db"/);
  });

  it("flags missing fields, bad enums, unknown types and mixed sessions", () => {
    const bad = impl("backend");
    delete bad.files_created;
    bad.self_assessment = "great";
    const errors = run(plan(["backend"]), bad, { type: "HELLO", session: "s2" }).join("\n");
    assert.match(errors, /missing "files_created"/);
    assert.match(errors, /invalid self_assessment "great"/);
    assert.match(errors, /unknown message type "HELLO"/);
    assert.match(errors, /mixes 2 sessions/);
  });

  it("reports non-array issues/findings and non-object items instead of crashing", () => {
    const badReview = review("backend");
    badReview.issues = 5;
    const badSec = sec();
    badSec.findings = [null, "oops", { severity: "minor" }];
    const errors = run(plan(["backend"]), impl("backend"), badReview, badSec).join("\n");
    assert.match(errors, /REVIEW_RESULT "issues" must be an array/);
    assert.match(errors, /SECURITY_RESULT findings\[0\] must be an object/);
    assert.match(errors, /SECURITY_RESULT findings\[1\] must be an object/);
    assert.doesNotMatch(errors, /invalid severity/);
  });

  it("requires agents_needed to be a non-empty list of known experts", () => {
    assert.match(run(plan("backend"), impl("b")).join("\n"), /agents_needed must be a non-empty array/);
    assert.match(run(plan("backend"), impl("b")).join("\n"), /unassigned agent "b"/);
    assert.match(run(plan([])).join(), /agents_needed must be a non-empty array/);
    assert.match(run(plan(["backend", "mobile"])).join(), /unknown expert "mobile"/);
  });

  it("rejects an empty trail and reports an unreadable file instead of crashing", () => {
    assert.match(run().join(), /audit trail is empty/);
    const { count, errors } = validateFile(join(ROOT, "examples", "no-such-run", "messages.jsonl"), ROOT);
    assert.equal(count, 0);
    assert.match(errors.join(), /cannot read file \(ENOENT\)/);
  });

  it("requires the trail to start with FEATURE_PLAN", () => {
    assert.match(run(impl("backend")).join(), /first message must be FEATURE_PLAN/);
  });

  it("reports malformed JSON lines with their line number", () => {
    const { messages, errors } = parseJsonl('{"type":"FEATURE_PLAN"}\n\nnot json\n[1]\n');
    assert.equal(messages.length, 1);
    assert.equal(errors.length, 2);
    assert.match(errors[0], /^line 3:/);
  });

  it("strips a leading UTF-8 BOM so the first record still parses", () => {
    const { messages, errors } = parseJsonl('\uFEFF{"type":"FEATURE_PLAN","session":"s"}\n{"type":"SHIP_DONE"}\n');
    assert.deepEqual(errors, []);
    assert.equal(messages.length, 2);
    assert.equal(messages[0].msg.type, "FEATURE_PLAN");
    assert.equal(messages[0].line, 1);
  });
});

describe("CLI", () => {
  it("exits 2 on missing files or unknown flags instead of treating flags as paths", () => {
    const script = join(ROOT, "scripts", "validate-messages.mjs");
    const none = spawnSync(process.execPath, [script], { encoding: "utf8" });
    assert.equal(none.status, 2);
    assert.match(none.stderr, /usage:/);

    const flag = spawnSync(process.execPath, [script, "--help"], { encoding: "utf8" });
    assert.equal(flag.status, 2);
    assert.match(flag.stderr, /usage:/);
    assert.doesNotMatch(flag.stderr, /cannot read file/);
  });
});

describe("sample run", () => {
  it("examples/conductor-phase1-run/messages.jsonl conforms to the protocol", () => {
    const { count, errors } = validateFile(join(ROOT, "examples", "conductor-phase1-run", "messages.jsonl"), ROOT);
    assert.deepEqual(errors, []);
    assert.equal(count, 13);
  });
});
