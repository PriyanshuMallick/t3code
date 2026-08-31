/**
 * Working/Settled grouping for mobile's Agents sheet. Web's AgentsPanel keeps
 * workflow phase structure (PhaseRail, per-phase collapse); mobile only needs
 * the flat roster split the plan calls for, so workflow members and direct
 * spawns fold into one spawn-ordered list before grouping.
 */
import {
  isTerminalSubagentStatus,
  type AgentPanelModel,
  type RuntimeSubagent,
  type RuntimeSubagentStatus,
} from "@t3tools/client-runtime/state/subagentRuntime";

/** Spawn-ordered flat roster: direct spawns plus every workflow's members
 * (or the coordinator itself, for a workflow with none yet). */
export function flattenAgentPanelRoster(model: AgentPanelModel): ReadonlyArray<RuntimeSubagent> {
  const flat: RuntimeSubagent[] = [...model.directAgents];
  for (const group of model.workflows) {
    const members = [...group.phases.flatMap((phase) => phase.members), ...group.unphasedMembers];
    flat.push(...(members.length > 0 ? members : [group.workflow]));
  }
  return flat
    .slice()
    .sort((a, b) => a.firstSeenAt.localeCompare(b.firstSeenAt) || a.id.localeCompare(b.id));
}

/** Settled = done with active work, including idle (a resumable-but-resting
 * Codex child reads as done until reactivated — same rule as web's status
 * dots). */
export function isSettledSubagentStatus(status: RuntimeSubagentStatus): boolean {
  return status === "idle" || isTerminalSubagentStatus(status);
}

export interface AgentPanelSections {
  readonly working: ReadonlyArray<RuntimeSubagent>;
  readonly settled: ReadonlyArray<RuntimeSubagent>;
  /** Settled agents hidden by a prior Clear press; the sheet's "Show
   * cleared (N)" affordance surfaces this count and can reset the set. */
  readonly clearedCount: number;
}

/**
 * `clearedIds` is presentation-only state the caller owns (per thread, not
 * persisted): ids frozen into the set at the moment Clear was pressed. An
 * agent that finishes AFTER that moment is not in the set, so it reappears in
 * Settled normally — clearing hides a snapshot, not a rule.
 */
export function groupAgentPanelRoster(
  roster: ReadonlyArray<RuntimeSubagent>,
  clearedIds: ReadonlySet<string>,
): AgentPanelSections {
  const working: RuntimeSubagent[] = [];
  const settled: RuntimeSubagent[] = [];
  let clearedCount = 0;
  for (const agent of roster) {
    if (!isSettledSubagentStatus(agent.status)) {
      working.push(agent);
      continue;
    }
    if (clearedIds.has(agent.id)) {
      clearedCount += 1;
    } else {
      settled.push(agent);
    }
  }
  return { working, settled, clearedCount };
}
