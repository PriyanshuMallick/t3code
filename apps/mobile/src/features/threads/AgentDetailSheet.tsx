/**
 * Single-agent drill-down: spawn prompt + full transcript (text/thinking
 * notes, plus expandable tool rows), pushed from AgentsSheet. Tool rows come
 * straight from the agent's own transcript fold (task.note noteKind "tool"
 * carries toolName/toolInput/toolOutput) — no separate merge with
 * agent-attributed tool activities.
 */
import {
  deriveAgentPanelModel,
  foldSubagentActivities,
  formatSubagentModelLabel,
  formatSubagentTokenCount,
  isActiveSubagentStatus,
  type RuntimeSubagent,
  type SubagentTranscriptEntry,
} from "@t3tools/client-runtime/state/subagentRuntime";
import { EnvironmentId, RuntimeTaskId, ThreadId } from "@t3tools/contracts";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { useMemo, useState } from "react";
import { FlatList, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AndroidSheetHeader } from "../../components/AndroidScreenHeader";
import { AppText as Text } from "../../components/AppText";
import { EmptyState } from "../../components/EmptyState";
import { SymbolView } from "../../components/AppSymbol";
import { cn } from "../../lib/cn";
import { flattenAgentPanelRoster, isSettledSubagentStatus } from "../../lib/agent-panel-grouping";
import {
  hasNativeSelectableMarkdownText,
  Markdown,
  SelectableMarkdownText,
  useMarkdownPreviewStyles,
} from "../../lib/useMarkdownPreviewStyles";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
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

function TranscriptNoteRow(props: { readonly entry: SubagentTranscriptEntry }) {
  const { entry } = props;
  const markdownStyles = useMarkdownPreviewStyles();
  if (entry.kind === "thinking") {
    return (
      <Text selectable className="text-foreground-muted text-sm italic leading-relaxed">
        {entry.text}
      </Text>
    );
  }
  return hasNativeSelectableMarkdownText() ? (
    <SelectableMarkdownText markdown={entry.text} textStyle={markdownStyles.nativeTextStyle} />
  ) : (
    <Markdown
      options={{ gfm: true }}
      renderers={markdownStyles.renderers}
      styles={markdownStyles.styles}
      theme={markdownStyles.theme}
    >
      {entry.text}
    </Markdown>
  );
}

function TranscriptToolRow(props: {
  readonly entry: SubagentTranscriptEntry;
  readonly expanded: boolean;
  readonly onToggle: () => void;
}) {
  const { entry, expanded, onToggle } = props;
  const label = entry.toolName ?? entry.text;
  const canExpand = entry.toolInput !== undefined || entry.toolOutput !== undefined;
  const fullDetail = expanded
    ? [entry.toolInput ? `Input\n${entry.toolInput}` : null, entry.toolOutput ? `Output\n${entry.toolOutput}` : null]
        .filter((value): value is string => value !== null)
        .join("\n\n")
    : null;

  return (
    <View className="gap-1">
      <Pressable
        accessibilityRole={canExpand ? "button" : undefined}
        accessibilityState={canExpand ? { expanded } : undefined}
        hitSlop={4}
        onPress={canExpand ? onToggle : undefined}
        className="flex-row items-center gap-1.5 rounded-md py-0.5 active:bg-subtle"
      >
        <View className="h-5 w-5 shrink-0 items-center justify-center">
          <SymbolView
            name={{ ios: "wrench", android: "build" }}
            size={13}
            weight="medium"
            type="monochrome"
            tintColorClassName="foreground-muted"
          />
        </View>
        <Text className="min-w-0 flex-1 font-mono text-xs text-foreground-secondary" numberOfLines={1}>
          {label}
        </Text>
        {canExpand ? (
          <SymbolView
            name={expanded ? "chevron.up" : "chevron.down"}
            size={11}
            tintColorClassName="accent-icon-subtle"
            type="monochrome"
          />
        ) : null}
      </Pressable>
      {fullDetail ? (
        <View className="ml-6 border-l border-border pb-1 pl-3 pt-0.5">
          <ScrollView
            nestedScrollEnabled
            directionalLockEnabled
            showsVerticalScrollIndicator
            className="max-h-60"
            contentContainerStyle={{ paddingRight: 8 }}
          >
            <Text selectable className="font-mono text-2xs leading-normal text-foreground-muted">
              {fullDetail}
            </Text>
          </ScrollView>
        </View>
      ) : null}
    </View>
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
  const environmentId = props.route.params.environmentId;
  const threadId = props.route.params.threadId;
  const agentId = props.route.params.agentId;
  const stopAgentTask = useAtomCommand(threadEnvironment.stopTask, "agent task stop");

  const agent = useMemo(() => {
    if (!selectedThreadDetail) {
      return null;
    }
    const model = deriveAgentPanelModel({
      agents: foldSubagentActivities(selectedThreadDetail.activities, { sessionLive: true }),
    });
    return flattenAgentPanelRoster(model).find((candidate) => candidate.id === agentId) ?? null;
  }, [agentId, selectedThreadDetail]);

  const [expandedToolKeys, setExpandedToolKeys] = useState<Readonly<Record<string, boolean>>>({});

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

  const rows = agent.transcript;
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
  const canStop = isActiveSubagentStatus(agent.status);
  const noTranscriptCaptured = isSettledSubagentStatus(agent.status) && rows.length === 0 && !agent.prompt;

  return (
    <View collapsable={false} className="flex-1 bg-sheet">
      {Platform.OS === "android" ? (
        <AndroidSheetHeader title={agent.title} onBack={() => navigation.goBack()} />
      ) : null}
      <FlatList
        data={rows}
        keyExtractor={(item, index) => `${item.kind}-${index}`}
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
              {agent.background ? (
                <SymbolView
                  name={{ ios: "terminal", android: "terminal" }}
                  size={13}
                  tintColorClassName="foreground-muted"
                  type="monochrome"
                />
              ) : null}
              <Text className="text-foreground min-w-0 shrink text-lg font-t3-bold" numberOfLines={1}>
                {agent.title}
              </Text>
              {role ? (
                <Text className="text-foreground-secondary shrink-0 text-xs font-medium" numberOfLines={1}>
                  {role}
                </Text>
              ) : null}
              {canStop ? (
                <Pressable
                  onPress={() =>
                    stopAgentTask({
                      environmentId: EnvironmentId.make(environmentId),
                      input: { threadId: ThreadId.make(threadId), taskId: RuntimeTaskId.make(agent.id) },
                    })
                  }
                  hitSlop={8}
                  className="ml-auto rounded-full border border-border px-2.5 py-1 active:opacity-70"
                >
                  <Text className="text-foreground-secondary text-2xs font-t3-bold">Stop</Text>
                </Pressable>
              ) : null}
            </View>
            <Text className="text-foreground-secondary text-sm">{STATUS_LABEL[agent.status]}</Text>
            {metrics.length > 0 ? (
              <Text className="text-foreground-muted text-xs">{metrics.join(" · ")}</Text>
            ) : null}
            {agent.prompt ? <PromptDisclosure prompt={agent.prompt} /> : null}
            {rows.length > 0 ? (
              <Text className="text-foreground-secondary text-2xs font-t3-bold uppercase tracking-[0.9px]">
                Transcript
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <Text className="text-foreground-muted text-sm">
            {noTranscriptCaptured ? "No transcript captured." : "No transcript yet for this agent."}
          </Text>
        }
        renderItem={({ item, index }) => {
          if (item.kind !== "tool") {
            return <TranscriptNoteRow entry={item} />;
          }
          const key = `${item.kind}-${index}`;
          return (
            <TranscriptToolRow
              entry={item}
              expanded={expandedToolKeys[key] ?? false}
              onToggle={() => setExpandedToolKeys((current) => ({ ...current, [key]: !current[key] }))}
            />
          );
        }}
      />
    </View>
  );
}
