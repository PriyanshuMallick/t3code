/**
 * Working/Finished grouping for the Agents panel (frozen spec: Working =
 * pending/running/waiting; Finished = everything else, including idle).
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
  readonly finished: AgentPanelSectionContent;
  readonly workingCount: number;
  readonly finishedCount: number;
  /** Items currently finished but hidden by a prior Clear click. */
  readonly clearedCount: number;
}

/**
 * Partitions the panel model into Working/Finished, then drops any
 * currently-finished item whose id is in clearedIds. Clearing is
 * presentation-only: callers own clearedIds and decide when to reset it.
 */
export function groupAgentPanelSections(
  model: AgentPanelModel,
  clearedIds: ReadonlySet<string>,
): AgentPanelSections {
  const workingWorkflows = model.workflows.filter((group) =>
    isActiveSubagentStatus(group.workflow.status),
  );
  const finishedWorkflowsAll = model.workflows.filter(
    (group) => !isActiveSubagentStatus(group.workflow.status),
  );
  const workingDirect = model.directAgents.filter((agent) => isActiveSubagentStatus(agent.status));
  const finishedDirectAll = model.directAgents.filter(
    (agent) => !isActiveSubagentStatus(agent.status),
  );

  const finishedWorkflows = finishedWorkflowsAll.filter(
    (group) => !clearedIds.has(group.workflow.id),
  );
  const finishedDirect = finishedDirectAll.filter((agent) => !clearedIds.has(agent.id));

  const clearedCount =
    finishedWorkflowsAll.length -
    finishedWorkflows.length +
    (finishedDirectAll.length - finishedDirect.length);

  return {
    working: { workflows: workingWorkflows, directAgents: workingDirect },
    finished: { workflows: finishedWorkflows, directAgents: finishedDirect },
    workingCount: workingWorkflows.length + workingDirect.length,
    finishedCount: finishedWorkflows.length + finishedDirect.length,
    clearedCount,
  };
}

/** ids of every item currently in the Finished bucket, pre-clear-filter.
 * Used to capture what a Clear click should hide. */
export function finishedItemIds(model: AgentPanelModel): ReadonlySet<string> {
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
 * must reappear in Finished the next time it settles, not stay hidden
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
