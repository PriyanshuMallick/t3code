/**
 * Mobile's Agents roster sheet: the flat Working/Settled view over the
 * native subagent fold (web's counterpart is AgentsPanel.tsx, which keeps
 * workflow phase structure mobile doesn't need — see the plan's "Panel
 * grouping spec"). Opened from the thread header when the fold reports any
 * agents; tapping a row pushes AgentDetailSheet for that agent's prompt and
 * transcript.
 */
import {
  deriveAgentPanelModel,
  foldSubagentActivities,
  formatSubagentModelLabel,
  formatSubagentTokenCount,
  isActiveSubagentStatus,
  type RuntimeSubagent,
  type RuntimeSubagentStatus,
} from "@t3tools/client-runtime/state/subagentRuntime";
import { EnvironmentId, RuntimeTaskId, ThreadId } from "@t3tools/contracts";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useMemo, useState } from "react";
import { FlatList, Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AndroidSheetHeader } from "../../components/AndroidScreenHeader";
import { AppText as Text } from "../../components/AppText";
import { EmptyState } from "../../components/EmptyState";
import { SymbolView } from "../../components/AppSymbol";
import { cn } from "../../lib/cn";
import {
  flattenAgentPanelRoster,
  groupAgentPanelRoster,
  isSettledSubagentStatus,
} from "../../lib/agent-panel-grouping";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { formatAgentElapsed } from "./agent-elapsed";
import { useSelectedThreadDetail } from "../../state/use-thread-detail";
import { useThreadSelection } from "../../state/use-thread-selection";

type AgentsSheetProps = StaticScreenProps<{
  readonly environmentId: string;
  readonly threadId: string;
}>;

const STATUS_DOT_CLASS: Record<RuntimeSubagentStatus, string> = {
  pending: "bg-info",
  running: "bg-info",
  waiting: "bg-info",
  idle: "bg-foreground-muted/50",
  completed: "bg-success",
  failed: "bg-danger",
  cancelled: "bg-foreground-muted/60",
  interrupted: "bg-foreground-muted/60",
};

const STATUS_LABEL: Record<RuntimeSubagentStatus, string> = {
  pending: "Working",
  running: "Working",
  waiting: "Working",
  idle: "Idle · resumable",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Stopped",
  interrupted: "Stopped",
};

function agentActivityText(agent: RuntimeSubagent): string | null {
  const live = agent.status === "running" || agent.status === "pending" || agent.status === "waiting";
  if (live) {
    return agent.progress ?? (agent.lastToolName ? `▸ ${agent.lastToolName}` : null) ?? agent.result ?? agent.error;
  }
  return agent.error ?? agent.result ?? agent.progress ?? (agent.lastToolName ? `▸ ${agent.lastToolName}` : null);
}

/** Matches the sidebar's collapsible shelf headers (ThreadListV2Snoozed/
 * SettledShelfHeader): a hairline divider with the label/count on the left
 * and a rotating chevron on the right. Count only shows while collapsed. */
function AccordionHeaderRow(props: {
  readonly label: string;
  readonly count: number;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly trailing?: React.ReactNode;
}) {
  return (
    <View className="mb-1.5 mt-3 flex-row items-center gap-2.5 px-1">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: props.expanded }}
        accessibilityHint={props.expanded ? `Collapses ${props.label}.` : `Expands ${props.label}.`}
        className="flex-1 flex-row items-center gap-2.5"
        onPress={props.onToggle}
        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
      >
        <Text className="text-foreground-tertiary text-xs font-t3-medium">
          {props.expanded ? props.label : `${props.label} (${props.count})`}
        </Text>
        <View className="h-px flex-1 bg-border" />
        <SymbolView
          name="chevron.down"
          size={10}
          tintColorClassName="accent-foreground-muted"
          type="monochrome"
          style={{ transform: [{ rotate: props.expanded ? "180deg" : "0deg" }] }}
        />
      </Pressable>
      {props.trailing}
    </View>
  );
}

function SettledSectionHeader(props: {
  readonly count: number;
  readonly clearedCount: number;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly onClear: () => void;
  readonly onShowCleared: () => void;
}) {
  const trailing =
    props.clearedCount > 0 ? (
      <Pressable onPress={props.onShowCleared} hitSlop={8}>
        <Text className="text-accent-icon text-2xs font-t3-bold">{`Show cleared (${props.clearedCount})`}</Text>
      </Pressable>
    ) : props.count > 0 && props.expanded ? (
      <Pressable onPress={props.onClear} hitSlop={8}>
        <Text className="text-foreground-secondary text-2xs font-t3-bold">Clear</Text>
      </Pressable>
    ) : null;

  return (
    <AccordionHeaderRow
      label="Settled"
      count={props.count}
      expanded={props.expanded}
      onToggle={props.onToggle}
      trailing={trailing}
    />
  );
}

function AgentRosterRow(props: {
  readonly agent: RuntimeSubagent;
  readonly onPress: () => void;
  readonly onStop: () => void;
}) {
  const { agent } = props;
  const settled = isSettledSubagentStatus(agent.status);
  const modelLabel = formatSubagentModelLabel(agent.model, agent.effort) ?? "Agent";
  const role =
    agent.role?.trim().toLocaleLowerCase() === agent.title.trim().toLocaleLowerCase()
      ? null
      : agent.role;
  const activity = agentActivityText(agent);
  const elapsed = agent.startedAt
    ? formatAgentElapsed(agent.startedAt, agent.status === "running" || agent.status === "waiting" ? null : agent.completedAt)
    : null;
  const subline = [modelLabel, STATUS_LABEL[agent.status], elapsed]
    .filter((value): value is string => value !== null)
    .join(" · ");
  const metrics = [
    agent.usage ? `${formatSubagentTokenCount(agent.usage.totalTokens)} tokens` : null,
    agent.usage?.toolUses !== undefined ? `${agent.usage.toolUses} tool uses` : null,
    activity,
  ]
    .filter((value): value is string => value !== null)
    .join(" · ");
  const canStop = isActiveSubagentStatus(agent.status);

  return (
    <Pressable
      onPress={props.onPress}
      className={cn(
        "flex-row items-center gap-3 rounded-[16px] border border-border bg-card px-3 py-3 active:opacity-70",
        settled && "opacity-70",
      )}
    >
      <View className={cn("mt-1.5 size-2 shrink-0 rounded-full", STATUS_DOT_CLASS[agent.status])} />
      <View className="min-w-0 flex-1 gap-0.5">
        <View className="flex-row items-center gap-2">
          {agent.background ? (
            <SymbolView
              name={{ ios: "terminal", android: "terminal" }}
              size={12}
              tintColorClassName="foreground-muted"
              type="monochrome"
            />
          ) : null}
          <Text className="text-foreground min-w-0 shrink text-base font-t3-bold" numberOfLines={1}>
            {agent.title}
          </Text>
          {role ? (
            <Text className="text-foreground-secondary shrink-0 text-2xs font-medium" numberOfLines={1}>
              {role}
            </Text>
          ) : null}
          {canStop ? (
            <Pressable
              onPress={(event) => {
                event.stopPropagation();
                props.onStop();
              }}
              hitSlop={8}
              className="ml-auto shrink-0 rounded-full border border-border px-2.5 py-1 active:opacity-70"
            >
              <Text className="text-foreground-secondary text-2xs font-t3-bold">Stop</Text>
            </Pressable>
          ) : null}
        </View>
        <Text className="text-foreground-secondary text-xs" numberOfLines={1}>
          {subline}
        </Text>
        {metrics.length > 0 ? (
          <Text className="text-foreground-muted text-2xs" numberOfLines={1}>
            {metrics}
          </Text>
        ) : null}
      </View>
      <SymbolView name="chevron.right" size={13} tintColorClassName="accent-icon-subtle" type="monochrome" />
    </Pressable>
  );
}

type RosterListItem =
  | { readonly type: "working-header"; readonly key: string; readonly count: number }
  | {
      readonly type: "settled-header";
      readonly key: string;
      readonly count: number;
      readonly clearedCount: number;
    }
  | { readonly type: "agent"; readonly key: string; readonly agent: RuntimeSubagent };

export function AgentsSheet(props: AgentsSheetProps) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  useThreadSelection(); // resolves this sheet's own route params into the active thread scope
  const selectedThreadDetail = useSelectedThreadDetail();
  const environmentId = props.route.params.environmentId;
  const threadId = props.route.params.threadId;
  const stopAgentTask = useAtomCommand(threadEnvironment.stopTask, "agent task stop");

  const model = useMemo(() => {
    if (!selectedThreadDetail) {
      return null;
    }
    return deriveAgentPanelModel({
      agents: foldSubagentActivities(selectedThreadDetail.activities, { sessionLive: true }),
    });
  }, [selectedThreadDetail]);

  const roster = useMemo(() => (model ? flattenAgentPanelRoster(model) : []), [model]);

  // Presentation-only, per-thread: not persisted, reset whenever this sheet
  // instance is torn down (a reload brings cleared agents back, per spec).
  const [clearedIds, setClearedIds] = useState<ReadonlySet<string>>(() => new Set());
  const sections = useMemo(() => groupAgentPanelRoster(roster, clearedIds), [roster, clearedIds]);

  // Accordion state, presentation-only: Working starts open (it's what the
  // user is here to watch), Settled starts closed.
  const [workingExpanded, setWorkingExpanded] = useState(true);
  const [settledExpanded, setSettledExpanded] = useState(false);

  const openAgent = (agentId: string) => {
    navigation.navigate("ThreadAgentDetail", { environmentId, threadId, agentId });
  };
  const stopAgent = (agentId: string) =>
    stopAgentTask({
      environmentId: EnvironmentId.make(environmentId),
      input: { threadId: ThreadId.make(threadId), taskId: RuntimeTaskId.make(agentId) },
    });

  const listData: ReadonlyArray<RosterListItem> = [
    ...(sections.working.length > 0
      ? ([{ type: "working-header", key: "working-header", count: sections.working.length }] as const)
      : []),
    ...(workingExpanded ? sections.working.map((agent) => ({ type: "agent" as const, key: agent.id, agent })) : []),
    ...(sections.settled.length > 0 || sections.clearedCount > 0
      ? ([
          {
            type: "settled-header",
            key: "settled-header",
            count: sections.settled.length,
            clearedCount: sections.clearedCount,
          },
        ] as const)
      : []),
    ...(settledExpanded ? sections.settled.map((agent) => ({ type: "agent" as const, key: agent.id, agent })) : []),
  ];

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      {Platform.OS === "android" ? (
        <AndroidSheetHeader title="Agents" onBack={() => navigation.goBack()} />
      ) : null}
      {!model || !model.hasAgents ? (
        <EmptyState
          variant="plain"
          title="No agents yet"
          detail="When this thread spawns subagents, they show up here with live status, activity, and token usage."
        />
      ) : (
        <FlatList
          data={listData}
          keyExtractor={(item) => item.key}
          contentContainerStyle={{
            paddingBottom: Math.max(insets.bottom, 18) + 18,
            paddingHorizontal: 16,
            paddingTop: 4,
            gap: 6,
          }}
          renderItem={({ item }) => {
            if (item.type === "working-header") {
              return (
                <AccordionHeaderRow
                  label="Working"
                  count={item.count}
                  expanded={workingExpanded}
                  onToggle={() => setWorkingExpanded((value) => !value)}
                />
              );
            }
            if (item.type === "settled-header") {
              return (
                <SettledSectionHeader
                  count={item.count}
                  clearedCount={item.clearedCount}
                  expanded={settledExpanded}
                  onToggle={() => setSettledExpanded((value) => !value)}
                  onClear={() =>
                    setClearedIds((current) => {
                      const next = new Set(current);
                      for (const agent of sections.settled) next.add(agent.id);
                      return next;
                    })
                  }
                  onShowCleared={() => setClearedIds(new Set())}
                />
              );
            }
            return (
              <AgentRosterRow
                agent={item.agent}
                onPress={() => openAgent(item.agent.id)}
                onStop={() => stopAgent(item.agent.id)}
              />
            );
          }}
        />
      )}
    </View>
  );
}
