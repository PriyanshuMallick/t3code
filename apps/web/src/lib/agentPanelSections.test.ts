import type {
  AgentPanelModel,
  AgentPanelWorkflowGroup,
  RuntimeSubagent,
  RuntimeSubagentStatus,
} from "@t3tools/client-runtime/state/subagentRuntime";
import { describe, expect, it } from "vite-plus/test";

import { settledItemIds, groupAgentPanelSections, workingItemIds } from "./agentPanelSections";

function agent(id: string, status: RuntimeSubagentStatus): RuntimeSubagent {
  return {
    id,
    kind: "subagent",
    title: id,
    role: null,
    model: null,
    effort: null,
    status,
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
    firstSeenAt: "2026-01-01T00:00:00.000Z",
    startedAt: null,
    completedAt: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function workflowGroup(id: string, status: RuntimeSubagentStatus): AgentPanelWorkflowGroup {
  return {
    workflow: { ...agent(id, status), kind: "workflow" },
    phases: [],
    unphasedMembers: [],
  };
}

function model(
  workflows: ReadonlyArray<AgentPanelWorkflowGroup>,
  directAgents: ReadonlyArray<RuntimeSubagent>,
): AgentPanelModel {
  return {
    workflows,
    directAgents,
    runningCount: 0,
    waitingCount: 0,
    idleCount: 0,
    settledCount: 0,
    totalTokens: 0,
    hasAgents: true,
    liveCount: 0,
  };
}

describe("groupAgentPanelSections", () => {
  it("buckets pending/running/waiting as Working and everything else (incl. idle) as Settled", () => {
    const m = model(
      [],
      [
        agent("pending", "pending"),
        agent("running", "running"),
        agent("waiting", "waiting"),
        agent("idle", "idle"),
        agent("completed", "completed"),
        agent("failed", "failed"),
        agent("cancelled", "cancelled"),
        agent("interrupted", "interrupted"),
      ],
    );
    const sections = groupAgentPanelSections(m, new Set());
    expect(sections.working.directAgents.map((a) => a.id)).toEqual([
      "pending",
      "running",
      "waiting",
    ]);
    expect(sections.settled.directAgents.map((a) => a.id)).toEqual([
      "idle",
      "completed",
      "failed",
      "cancelled",
      "interrupted",
    ]);
    expect(sections.workingCount).toBe(3);
    expect(sections.settledCount).toBe(5);
    expect(sections.clearedCount).toBe(0);
  });

  it("places a whole workflow group by its coordinator's status, not its members'", () => {
    const liveWorkflow = workflowGroup("wf-live", "running");
    const settledWorkflow = workflowGroup("wf-done", "completed");
    const m = model([liveWorkflow, settledWorkflow], []);
    const sections = groupAgentPanelSections(m, new Set());
    expect(sections.working.workflows.map((g) => g.workflow.id)).toEqual(["wf-live"]);
    expect(sections.settled.workflows.map((g) => g.workflow.id)).toEqual(["wf-done"]);
  });

  it("preserves stable order within each section", () => {
    const m = model(
      [],
      [agent("b", "running"), agent("a", "running"), agent("c", "completed")],
    );
    const sections = groupAgentPanelSections(m, new Set());
    expect(sections.working.directAgents.map((a) => a.id)).toEqual(["b", "a"]);
  });

  it("Clear hides currently-settled items and reports a cleared count", () => {
    const m = model(
      [],
      [agent("live", "running"), agent("done-1", "completed"), agent("done-2", "failed")],
    );
    const cleared = settledItemIds(m);
    const sections = groupAgentPanelSections(m, cleared);
    expect(sections.settled.directAgents).toEqual([]);
    expect(sections.settledCount).toBe(0);
    expect(sections.clearedCount).toBe(2);
    // Working is untouched by clearing.
    expect(sections.working.directAgents.map((a) => a.id)).toEqual(["live"]);
  });

  it("an item settling after a Clear click is not hidden", () => {
    const before = model([], [agent("done-1", "completed"), agent("still-running", "running")]);
    const cleared = settledItemIds(before);

    const after = model(
      [],
      [agent("done-1", "completed"), agent("still-running", "completed")],
    );
    const sections = groupAgentPanelSections(after, cleared);
    expect(sections.settled.directAgents.map((a) => a.id)).toEqual(["still-running"]);
    expect(sections.clearedCount).toBe(1);
  });

  it("workingItemIds identifies items to prune from a stale cleared set on reactivation", () => {
    const reactivated = model([], [agent("re-run", "running")]);
    expect(workingItemIds(reactivated).has("re-run")).toBe(true);
    expect(settledItemIds(reactivated).has("re-run")).toBe(false);
  });
});
