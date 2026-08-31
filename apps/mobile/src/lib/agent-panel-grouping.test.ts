import { describe, expect, it } from "vite-plus/test";
import type {
  AgentPanelModel,
  RuntimeSubagent,
  RuntimeSubagentStatus,
} from "@t3tools/client-runtime/state/subagentRuntime";

import { flattenAgentPanelRoster, groupAgentPanelRoster } from "./agent-panel-grouping";

function makeAgent(
  overrides: Partial<RuntimeSubagent> & Pick<RuntimeSubagent, "id" | "status" | "firstSeenAt">,
): RuntimeSubagent {
  return {
    kind: "subagent",
    title: overrides.id,
    role: null,
    model: null,
    effort: null,
    activationCount: 1,
    usage: null,
    progress: null,
    lastToolName: null,
    result: null,
    error: null,
    outputFile: null,
    parentAgentId: null,
    agentIndex: null,
    phaseIndex: null,
    phaseTitle: null,
    attempt: null,
    workflowName: null,
    phases: [],
    runHandles: null,
    recentActivity: [],
    prompt: null,
    transcript: [],
    background: false,
    startedAt: overrides.firstSeenAt,
    completedAt: null,
    updatedAt: overrides.firstSeenAt,
    ...overrides,
  };
}

function emptyModel(overrides: Partial<AgentPanelModel> = {}): AgentPanelModel {
  return {
    workflows: [],
    directAgents: [],
    runningCount: 0,
    waitingCount: 0,
    idleCount: 0,
    settledCount: 0,
    totalTokens: 0,
    hasAgents: true,
    liveCount: 0,
    ...overrides,
  };
}

describe("flattenAgentPanelRoster", () => {
  it("orders direct spawns and workflow members together by spawn time", () => {
    const direct = makeAgent({ id: "direct-1", status: "running", firstSeenAt: "2026-01-01T00:00:02Z" });
    const member = makeAgent({
      id: "member-1",
      status: "completed",
      firstSeenAt: "2026-01-01T00:00:01Z",
      parentAgentId: "wf-1",
    });
    const workflow = makeAgent({
      id: "wf-1",
      kind: "workflow",
      status: "running",
      firstSeenAt: "2026-01-01T00:00:00Z",
    });
    const model = emptyModel({
      directAgents: [direct],
      workflows: [{ workflow, phases: [], unphasedMembers: [member] }],
    });

    expect(flattenAgentPanelRoster(model).map((agent) => agent.id)).toEqual([
      "member-1",
      "direct-1",
    ]);
  });

  it("falls back to the coordinator row when a workflow has no members yet", () => {
    const workflow = makeAgent({ id: "wf-1", kind: "workflow", status: "pending", firstSeenAt: "2026-01-01T00:00:00Z" });
    const model = emptyModel({ workflows: [{ workflow, phases: [], unphasedMembers: [] }] });

    expect(flattenAgentPanelRoster(model).map((agent) => agent.id)).toEqual(["wf-1"]);
  });
});

describe("groupAgentPanelRoster", () => {
  const roster: ReadonlyArray<RuntimeSubagent> = [
    makeAgent({ id: "running", status: "running", firstSeenAt: "2026-01-01T00:00:00Z" }),
    makeAgent({ id: "waiting", status: "waiting", firstSeenAt: "2026-01-01T00:00:01Z" }),
    makeAgent({ id: "idle", status: "idle", firstSeenAt: "2026-01-01T00:00:02Z" }),
    makeAgent({ id: "completed", status: "completed", firstSeenAt: "2026-01-01T00:00:03Z" }),
    makeAgent({ id: "failed", status: "failed", firstSeenAt: "2026-01-01T00:00:04Z" }),
  ];

  const statuses: ReadonlyArray<RuntimeSubagentStatus> = [
    "pending",
    "running",
    "waiting",
    "idle",
    "completed",
    "failed",
    "cancelled",
    "interrupted",
  ];

  it("splits pending/running/waiting into Working and everything else (incl. idle) into Settled", () => {
    const sections = groupAgentPanelRoster(roster, new Set());
    expect(sections.working.map((agent) => agent.id)).toEqual(["running", "waiting"]);
    expect(sections.settled.map((agent) => agent.id)).toEqual(["idle", "completed", "failed"]);
    expect(sections.clearedCount).toBe(0);
  });

  it("classifies every status into exactly one section", () => {
    for (const status of statuses) {
      const agent = makeAgent({ id: status, status, firstSeenAt: "2026-01-01T00:00:00Z" });
      const sections = groupAgentPanelRoster([agent], new Set());
      const inWorking = sections.working.some((a) => a.id === status);
      const inSettled = sections.settled.some((a) => a.id === status);
      expect(inWorking !== inSettled).toBe(true);
    }
  });

  it("hides cleared ids from Settled and counts them", () => {
    const sections = groupAgentPanelRoster(roster, new Set(["completed", "failed"]));
    expect(sections.settled.map((agent) => agent.id)).toEqual(["idle"]);
    expect(sections.clearedCount).toBe(2);
  });

  it("shows an agent that finishes again after its earlier run was cleared", () => {
    // "completed" was cleared at click time; a later run put it back in a
    // live status, so it must not be treated as still-cleared.
    const reactivated = roster.map((agent) =>
      agent.id === "completed" ? { ...agent, status: "running" as const } : agent,
    );
    const sections = groupAgentPanelRoster(reactivated, new Set(["completed"]));
    expect(sections.working.map((agent) => agent.id)).toContain("completed");
    expect(sections.settled.map((agent) => agent.id)).not.toContain("completed");
  });
});
