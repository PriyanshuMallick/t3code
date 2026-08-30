/**
 * Mobile's Agents roster sheet: the flat Working/Finished view over the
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
  type RuntimeSubagent,
  type RuntimeSubagentStatus,
} from "@t3tools/client-runtime/state/subagentRuntime";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useMemo, useState } from "react";
import { FlatList, Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AndroidSheetHeader } from "../../components/AndroidScreenHeader";
import { AppText as Text } from "../../components/AppText";
import { EmptyState } from "../../components/EmptyState";
import { SymbolView } from "../../components/AppSymbol";
import { cn } from "../../lib/cn";
import { flattenAgentPanelRoster, groupAgentPanelRoster } from "../../lib/agent-panel-grouping";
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

function SectionHeader(props: { readonly label: string }) {
  return (
    <Text className="text-foreground-secondary px-1 pb-1 pt-3 text-2xs font-t3-bold uppercase tracking-[0.9px]">
      {props.label}
    </Text>
  );
}

function FinishedSectionHeader(props: {
  readonly count: number;
  readonly clearedCount: number;
  readonly onClear: () => void;
  readonly onShowCleared: () => void;
}) {
  return (
    <View className="flex-row items-center justify-between px-1 pb-1 pt-3">
      <Text className="text-foreground-secondary text-2xs font-t3-bold uppercase tracking-[0.9px]">
        {`Finished (${props.count})`}
      </Text>
      {props.clearedCount > 0 ? (
        <Pressable onPress={props.onShowCleared} hitSlop={8}>
          <Text className="text-accent-icon text-2xs font-t3-bold">{`Show cleared (${props.clearedCount})`}</Text>
        </Pressable>
      ) : props.count > 0 ? (
        <Pressable onPress={props.onClear} hitSlop={8}>
          <Text className="text-foreground-secondary text-2xs font-t3-bold">Clear</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function AgentRosterRow(props: { readonly agent: RuntimeSubagent; readonly onPress: () => void }) {
  const { agent } = props;
  const modelLabel = formatSubagentModelLabel(agent.model, agent.effort);
  const role =
    agent.role?.trim().toLocaleLowerCase() === agent.title.trim().toLocaleLowerCase()
      ? null
      : agent.role;
  const activity = agentActivityText(agent);
  const elapsed = agent.startedAt
    ? formatAgentElapsed(agent.startedAt, agent.status === "running" || agent.status === "waiting" ? null : agent.completedAt)
    : null;
  const metadata = [
    modelLabel,
    agent.usage ? `${formatSubagentTokenCount(agent.usage.totalTokens)} tok` : null,
    elapsed,
  ].filter((value): value is string => value !== null);

  return (
    <Pressable
      onPress={props.onPress}
      className="flex-row items-center gap-3 rounded-[16px] border border-border bg-card px-3 py-3 active:opacity-70"
    >
      <View className={cn("mt-1.5 size-2 shrink-0 rounded-full", STATUS_DOT_CLASS[agent.status])} />
      <View className="min-w-0 flex-1 gap-0.5">
        <View className="flex-row items-baseline gap-2">
          <Text className="text-foreground min-w-0 shrink text-base font-t3-bold" numberOfLines={1}>
            {agent.title}
          </Text>
          {role ? (
            <Text className="text-foreground-secondary shrink-0 text-2xs font-medium" numberOfLines={1}>
              {role}
            </Text>
          ) : null}
        </View>
        <Text className="text-foreground-secondary text-xs" numberOfLines={1}>
          {activity ?? STATUS_LABEL[agent.status]}
        </Text>
        {metadata.length > 0 ? (
          <Text className="text-foreground-muted text-2xs" numberOfLines={1}>
            {metadata.join(" · ")}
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
      readonly type: "finished-header";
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

  const openAgent = (agentId: string) => {
    navigation.navigate("ThreadAgentDetail", { environmentId, threadId, agentId });
  };

  const listData: ReadonlyArray<RosterListItem> = [
    ...(sections.working.length > 0
      ? ([{ type: "working-header", key: "working-header", count: sections.working.length }] as const)
      : []),
    ...sections.working.map((agent) => ({ type: "agent" as const, key: agent.id, agent })),
    ...(sections.finished.length > 0 || sections.clearedCount > 0
      ? ([
          {
            type: "finished-header",
            key: "finished-header",
            count: sections.finished.length,
            clearedCount: sections.clearedCount,
          },
        ] as const)
      : []),
    ...sections.finished.map((agent) => ({ type: "agent" as const, key: agent.id, agent })),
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
              return <SectionHeader label={`Working (${item.count})`} />;
            }
            if (item.type === "finished-header") {
              return (
                <FinishedSectionHeader
                  count={item.count}
                  clearedCount={item.clearedCount}
                  onClear={() =>
                    setClearedIds((current) => {
                      const next = new Set(current);
                      for (const agent of sections.finished) next.add(agent.id);
                      return next;
                    })
                  }
                  onShowCleared={() => setClearedIds(new Set())}
                />
              );
            }
            return <AgentRosterRow agent={item.agent} onPress={() => openAgent(item.agent.id)} />;
          }}
        />
      )}
    </View>
  );
}
