/**
 * Agent detail takeover for the Agents panel: identity, spawn prompt, and the
 * full transcript for one subagent. Rendered in place of the roster (AgentsPanel
 * owns the list/detail toggle) so it inherits the same panel chrome.
 *
 * Live agents keep updating here exactly like their row does: static status
 * dot, a DOM-write elapsed timer (AgentElapsed, zero React commits per tick),
 * and a transcript that auto-follows to the bottom only while the agent is
 * still working — once it settles, scroll position stops moving under the
 * reader.
 *
 * Tool entries render with the exact expandable row from the main chat
 * (PlainWorkEntryRow, from MessagesTimeline) instead of a rebuilt one: full
 * input/output detail lives in agent-attributed tool activities
 * (payload.agentId), which deriveAgentToolWorkLogEntries turns into the same
 * WorkLogEntry shape the parent timeline uses. Text/thinking notes come from
 * the agent's own transcript fold and interleave by timestamp.
 */
import {
  isActiveSubagentStatus,
  type RuntimeSubagent,
  type SubagentTranscriptEntry,
} from "@t3tools/client-runtime/state/subagentRuntime";
import { formatSubagentModelLabel } from "@t3tools/client-runtime/state/subagentRuntime";
import type { OrchestrationThreadActivity } from "@t3tools/contracts";
import { ArrowLeft, ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  AgentElapsed,
  STATUS_VISUALS,
  StatusDot,
  subagentRoleLabel,
  subagentUsageMetrics,
} from "~/components/agentPanelPrimitives";
import ChatMarkdown from "~/components/ChatMarkdown";
import { PlainWorkEntryRow } from "~/components/chat/MessagesTimeline";
import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { cn } from "~/lib/utils";
import { deriveAgentToolWorkLogEntries, type WorkLogEntry } from "~/session-logic";

function SpawnPromptSection({ prompt }: { prompt: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-md border border-border/50">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left text-[.65rem] font-medium uppercase tracking-wider text-muted-foreground hover:bg-accent/40"
      >
        {open ? (
          <ChevronDown aria-hidden className="size-3 shrink-0" />
        ) : (
          <ChevronRight aria-hidden className="size-3 shrink-0" />
        )}
        Spawn prompt
      </button>
      {open ? (
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words border-t border-border/50 bg-background/60 p-2 font-mono text-[.7rem] leading-relaxed text-foreground/90">
          {prompt}
        </pre>
      ) : null}
    </div>
  );
}

function NoteRow({ note, cwd }: { note: SubagentTranscriptEntry; cwd: string | undefined }) {
  if (note.kind === "thinking") {
    return <p className="whitespace-pre-wrap text-xs italic text-muted-foreground">{note.text}</p>;
  }
  return <ChatMarkdown text={note.text} cwd={cwd} className="text-sm" />;
}

type TranscriptItem =
  | { readonly at: string; readonly kind: "note"; readonly note: SubagentTranscriptEntry }
  | { readonly at: string; readonly kind: "tool"; readonly workEntry: WorkLogEntry };

function isNoteEntry(
  entry: SubagentTranscriptEntry,
): entry is SubagentTranscriptEntry & { kind: "text" | "thinking" } {
  return entry.kind !== "tool";
}

/** Newest entry at the bottom; auto-follows only while the agent is live so a
 * settled transcript never jumps under a reader who scrolled up to read it. */
function AgentTranscript({
  agent,
  threadActivities,
  workspaceRoot,
}: {
  agent: RuntimeSubagent;
  threadActivities: ReadonlyArray<OrchestrationThreadActivity>;
  workspaceRoot: string | undefined;
}) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const live = isActiveSubagentStatus(agent.status);

  const toolEntries = useMemo(
    () => deriveAgentToolWorkLogEntries(threadActivities, agent.id),
    [threadActivities, agent.id],
  );
  const items = useMemo<TranscriptItem[]>(() => {
    const notes: TranscriptItem[] = agent.transcript
      .filter(isNoteEntry)
      .map((note) => ({ at: note.at, kind: "note", note }));
    const tools: TranscriptItem[] = toolEntries.map((workEntry) => ({
      at: workEntry.createdAt,
      kind: "tool",
      workEntry,
    }));
    return [...notes, ...tools].sort((a, b) => a.at.localeCompare(b.at));
  }, [agent.transcript, toolEntries]);

  useEffect(() => {
    if (live) {
      bottomRef.current?.scrollIntoView({ block: "end" });
    }
  }, [items.length, live]);

  if (items.length === 0) {
    // Old threads predate this feature: prompt is null and nothing was ever
    // captured, which reads differently from a fresh agent still working.
    return (
      <p className="px-2 py-3 text-xs text-muted-foreground">
        {agent.prompt === null ? "No transcript captured." : "No transcript yet."}
      </p>
    );
  }

  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col gap-2 p-2">
        {items.map((item, index) =>
          item.kind === "note" ? (
            <NoteRow key={`note_${item.at}_${index}`} note={item.note} cwd={workspaceRoot} />
          ) : (
            <PlainWorkEntryRow
              key={item.workEntry.id}
              workEntry={item.workEntry}
              workspaceRoot={workspaceRoot}
              isExpandedToolGroupEntry={false}
            />
          ),
        )}
        <div ref={bottomRef} />
      </div>
    </ScrollArea>
  );
}

export function AgentDetailView({
  agent,
  threadActivities,
  workspaceRoot,
  onBack,
  onStop,
}: {
  agent: RuntimeSubagent;
  threadActivities: ReadonlyArray<OrchestrationThreadActivity>;
  workspaceRoot: string | undefined;
  onBack: () => void;
  onStop?: (() => void) | undefined;
}) {
  const visuals = STATUS_VISUALS[agent.status];
  const role = subagentRoleLabel(agent);
  const modelLabel = formatSubagentModelLabel(agent.model, agent.effort);
  const metrics = subagentUsageMetrics(agent);
  const isWorking = isActiveSubagentStatus(agent.status);
  const [isStopping, setIsStopping] = useState(false);
  useEffect(() => {
    if (!isWorking) setIsStopping(false);
  }, [isWorking]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-1.5 border-b border-border/60 px-1.5 py-1.5">
        <Button size="icon-sm" variant="ghost-muted" onClick={onBack} aria-label="Back to agents">
          <ArrowLeft aria-hidden className="size-4" />
        </Button>
        <StatusDot status={agent.status} />
        <span className="min-w-0 truncate text-sm font-medium">{agent.title}</span>
        {isWorking && onStop ? (
          <Button
            size="xs"
            variant="ghost-muted"
            className="ml-auto shrink-0"
            disabled={isStopping}
            onClick={() => {
              setIsStopping(true);
              onStop();
            }}
          >
            {isStopping ? "Stopping..." : "Stop"}
          </Button>
        ) : null}
      </header>
      <div className="flex flex-col gap-1.5 border-b border-border/60 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {role ? (
            <span className="max-w-40 shrink-0 truncate rounded-sm border border-border/60 px-1 font-mono text-[.65rem] text-muted-foreground">
              {role}
            </span>
          ) : null}
          {modelLabel ? (
            <span className="shrink-0 truncate rounded-sm border border-border/60 px-1 font-mono text-[.65rem] text-muted-foreground">
              {modelLabel}
            </span>
          ) : null}
          <span
            className={cn(
              "shrink-0 rounded-sm border px-1 font-mono text-[.65rem]",
              agent.status === "failed"
                ? "border-destructive/30 text-destructive-foreground"
                : "border-border/60 text-muted-foreground",
            )}
          >
            {visuals.label}
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[.7rem] tabular-nums text-muted-foreground/70">
          <AgentElapsed agent={agent} />
          {metrics.length > 0 ? <span>{metrics.join(" · ")}</span> : null}
        </div>
      </div>
      {agent.prompt !== null ? (
        <div className="border-b border-border/60 p-2">
          <SpawnPromptSection prompt={agent.prompt} />
        </div>
      ) : null}
      <AgentTranscript agent={agent} threadActivities={threadActivities} workspaceRoot={workspaceRoot} />
    </div>
  );
}
