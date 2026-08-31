/**
 * Working/Settled grouping for the Agents panel (frozen spec: Working =
 * pending/running/waiting; Settled = everything else, including idle).
 *
 * A workflow group is one item for section purposes: its bucket follows the
 * coordinator's own status, never a mix of its members' statuses. Tradeoff:
 * a live workflow can contain settled-looking member rows, and a settled
 * workflow can contain a stray active one — splitting members across
 * sections would fragment a single run's phase rail across two headers,
 * which reads worse than the occasional mismatched member.
 */
import {
  isActiveSubagentStatus,
  type AgentPanelModel,
  type AgentPanelWorkflowGroup,
  type RuntimeSubagent,
} from "@t3tools/client-runtime/state/subagentRuntime";

export interface AgentPanelSectionContent {
  readonly workflows: ReadonlyArray<AgentPanelWorkflowGroup>;
  readonly directAgents: ReadonlyArray<RuntimeSubagent>;
}

export interface AgentPanelSections {
  readonly working: AgentPanelSectionContent;
  readonly settled: AgentPanelSectionContent;
  readonly workingCount: number;
  readonly settledCount: number;
  /** Items currently settled but hidden by a prior Clear click. */
  readonly clearedCount: number;
}

/**
 * Partitions the panel model into Working/Settled, then drops any
 * currently-settled item whose id is in clearedIds. Clearing is
 * presentation-only: callers own clearedIds and decide when to reset it.
 */
export function groupAgentPanelSections(
  model: AgentPanelModel,
  clearedIds: ReadonlySet<string>,
): AgentPanelSections {
  const workingWorkflows = model.workflows.filter((group) =>
    isActiveSubagentStatus(group.workflow.status),
  );
  const settledWorkflowsAll = model.workflows.filter(
    (group) => !isActiveSubagentStatus(group.workflow.status),
  );
  const workingDirect = model.directAgents.filter((agent) => isActiveSubagentStatus(agent.status));
  const settledDirectAll = model.directAgents.filter(
    (agent) => !isActiveSubagentStatus(agent.status),
  );

  const settledWorkflows = settledWorkflowsAll.filter(
    (group) => !clearedIds.has(group.workflow.id),
  );
  const settledDirect = settledDirectAll.filter((agent) => !clearedIds.has(agent.id));

  const clearedCount =
    settledWorkflowsAll.length -
    settledWorkflows.length +
    (settledDirectAll.length - settledDirect.length);

  return {
    working: { workflows: workingWorkflows, directAgents: workingDirect },
    settled: { workflows: settledWorkflows, directAgents: settledDirect },
    workingCount: workingWorkflows.length + workingDirect.length,
    settledCount: settledWorkflows.length + settledDirect.length,
    clearedCount,
  };
}

/** ids of every item currently in the Settled bucket, pre-clear-filter.
 * Used to capture what a Clear click should hide. */
export function settledItemIds(model: AgentPanelModel): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const group of model.workflows) {
    if (!isActiveSubagentStatus(group.workflow.status)) ids.add(group.workflow.id);
  }
  for (const agent of model.directAgents) {
    if (!isActiveSubagentStatus(agent.status)) ids.add(agent.id);
  }
  return ids;
}

/** ids of every item currently in the Working bucket. Used to prune stale
 * cleared ids: once a cleared item goes back to Working (reactivation), it
 * must reappear in Settled the next time it settles, not stay hidden
 * forever. */
export function workingItemIds(model: AgentPanelModel): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const group of model.workflows) {
    if (isActiveSubagentStatus(group.workflow.status)) ids.add(group.workflow.id);
  }
  for (const agent of model.directAgents) {
    if (isActiveSubagentStatus(agent.status)) ids.add(agent.id);
  }
  return ids;
}
