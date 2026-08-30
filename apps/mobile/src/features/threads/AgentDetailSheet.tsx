/**
 * Single-agent drill-down: spawn prompt + full transcript (text/thinking/tool
 * narration), pushed from AgentsSheet. Web has no direct counterpart yet
 * (AgentsPanel.tsx's rows are flat, non-interactive) — this is the first
 * surface either client has for a subagent's prompt and transcript.
 */
import {
  deriveAgentPanelModel,
  foldSubagentActivities,
  formatSubagentModelLabel,
  formatSubagentTokenCount,
  type RuntimeSubagent,
  type SubagentTranscriptEntry,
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
import { flattenAgentPanelRoster } from "../../lib/agent-panel-grouping";
import { formatAgentElapsed } from "./agent-elapsed";
import { useSelectedThreadDetail } from "../../state/use-thread-detail";
import { useThreadSelection } from "../../state/use-thread-selection";

type AgentDetailSheetProps = StaticScreenProps<{
  readonly environmentId: string;
  readonly threadId: string;
  readonly agentId: string;
}>;

const STATUS_DOT_CLASS: Record<RuntimeSubagent["status"], string> = {
  pending: "bg-info",
  running: "bg-info",
  waiting: "bg-info",
  idle: "bg-foreground-muted/50",
  completed: "bg-success",
  failed: "bg-danger",
  cancelled: "bg-foreground-muted/60",
  interrupted: "bg-foreground-muted/60",
};

const STATUS_LABEL: Record<RuntimeSubagent["status"], string> = {
  pending: "Working",
  running: "Working",
  waiting: "Working",
  idle: "Idle · resumable",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Stopped",
  interrupted: "Stopped",
};

function TranscriptRow(props: { readonly entry: SubagentTranscriptEntry }) {
  const { entry } = props;
  const text = entry.kind === "tool" ? `▸ ${entry.text}` : entry.text;
  return (
    <Text
      selectable
      className={cn(
        "text-sm leading-relaxed",
        entry.kind === "thinking"
          ? "text-foreground-muted italic"
          : entry.kind === "tool"
            ? "text-foreground-secondary font-mono text-xs"
            : "text-foreground",
      )}
    >
      {text}
    </Text>
  );
}

function PromptDisclosure(props: { readonly prompt: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View className="rounded-[16px] border border-border bg-card">
      <Pressable
        onPress={() => setOpen((value) => !value)}
        className="flex-row items-center justify-between px-4 py-3"
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Text className="text-foreground text-sm font-t3-bold">Spawn prompt</Text>
        <SymbolView
          name={open ? "chevron.down" : "chevron.right"}
          size={13}
          tintColorClassName="accent-icon-subtle"
          type="monochrome"
        />
      </Pressable>
      {open ? (
        <Text selectable className="text-foreground-secondary px-4 pb-4 text-sm leading-relaxed">
          {props.prompt}
        </Text>
      ) : null}
    </View>
  );
}

export function AgentDetailSheet(props: AgentDetailSheetProps) {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  useThreadSelection(); // resolves this sheet's own route params into the active thread scope
  const selectedThreadDetail = useSelectedThreadDetail();
  const agentId = props.route.params.agentId;

  const agent = useMemo(() => {
    if (!selectedThreadDetail) {
      return null;
    }
    const model = deriveAgentPanelModel({
      agents: foldSubagentActivities(selectedThreadDetail.activities, { sessionLive: true }),
    });
    return flattenAgentPanelRoster(model).find((candidate) => candidate.id === agentId) ?? null;
  }, [agentId, selectedThreadDetail]);

  if (!agent) {
    return (
      <View collapsable={false} className="flex-1 bg-sheet">
        {Platform.OS === "android" ? (
          <AndroidSheetHeader title="Agent" onBack={() => navigation.goBack()} />
        ) : null}
        <EmptyState
          variant="plain"
          title="Agent unavailable"
          detail="This agent is no longer part of the thread's roster."
        />
      </View>
    );
  }

  const role =
    agent.role?.trim().toLocaleLowerCase() === agent.title.trim().toLocaleLowerCase()
      ? null
      : agent.role;
  const modelLabel = formatSubagentModelLabel(agent.model, agent.effort);
  const elapsed = agent.startedAt
    ? formatAgentElapsed(
        agent.startedAt,
        agent.status === "running" || agent.status === "waiting" ? null : agent.completedAt,
      )
    : null;
  const metrics = [
    modelLabel,
    agent.usage ? `${formatSubagentTokenCount(agent.usage.totalTokens)} tok` : null,
    agent.usage?.toolUses !== undefined ? `${agent.usage.toolUses} tools` : null,
    elapsed,
  ].filter((value): value is string => value !== null);

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      {Platform.OS === "android" ? (
        <AndroidSheetHeader title={agent.title} onBack={() => navigation.goBack()} />
      ) : null}
      <FlatList
        data={agent.transcript}
        keyExtractor={(_entry, index) => String(index)}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 18) + 18,
          paddingHorizontal: 16,
          paddingTop: 12,
          gap: 8,
        }}
        ListHeaderComponent={
          <View className="mb-3 gap-3">
            <View className="flex-row items-center gap-2">
              <View className={cn("size-2 shrink-0 rounded-full", STATUS_DOT_CLASS[agent.status])} />
              <Text className="text-foreground min-w-0 shrink text-lg font-t3-bold" numberOfLines={1}>
                {agent.title}
              </Text>
              {role ? (
                <Text className="text-foreground-secondary shrink-0 text-xs font-medium" numberOfLines={1}>
                  {role}
                </Text>
              ) : null}
            </View>
            <Text className="text-foreground-secondary text-sm">{STATUS_LABEL[agent.status]}</Text>
            {metrics.length > 0 ? (
              <Text className="text-foreground-muted text-xs">{metrics.join(" · ")}</Text>
            ) : null}
            {agent.prompt ? <PromptDisclosure prompt={agent.prompt} /> : null}
            {agent.transcript.length > 0 ? (
              <Text className="text-foreground-secondary text-2xs font-t3-bold uppercase tracking-[0.9px]">
                Transcript
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <Text className="text-foreground-muted text-sm">No transcript yet for this agent.</Text>
        }
        renderItem={({ item }) => <TranscriptRow entry={item} />}
      />
    </View>
  );
}
