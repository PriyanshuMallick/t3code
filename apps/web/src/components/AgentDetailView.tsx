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
 * Tool entries render as expandable rows sourced straight from the agent's
 * own transcript fold (task.note noteKind "tool" carries toolName/toolInput/
 * toolOutput); entries without input/output detail stay flat, non-expandable
 * rows (thin lastToolName ticks from providers that don't emit rich notes).
 */
import {
  isActiveSubagentStatus,
  type RuntimeSubagent,
  type SubagentTranscriptEntry,
} from "@t3tools/client-runtime/state/subagentRuntime";
import { formatSubagentModelLabel } from "@t3tools/client-runtime/state/subagentRuntime";
import { ArrowLeft, ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  AgentElapsed,
  STATUS_VISUALS,
  StatusDot,
  subagentRoleLabel,
  subagentUsageMetrics,
} from "~/components/agentPanelPrimitives";
import ChatMarkdown from "~/components/ChatMarkdown";
import { Button } from "~/components/ui/button";
import { ScrollArea } from "~/components/ui/scroll-area";
import { cn } from "~/lib/utils";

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

function ToolDetailBlock({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[.6rem] font-medium uppercase tracking-wider text-muted-foreground/70">
        {label}
      </p>
      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[.7rem] leading-relaxed text-foreground/90">
        {value}
      </pre>
    </div>
  );
}

function ToolTranscriptRow({ entry }: { entry: SubagentTranscriptEntry }) {
  const [open, setOpen] = useState(false);
  const label = entry.toolName ?? entry.text;
  const canExpand = entry.toolInput !== undefined || entry.toolOutput !== undefined;

  if (!canExpand) {
    return (
      <p className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
        <span aria-hidden>▸</span>
        {label}
      </p>
    );
  }

  return (
    <div className="rounded-md border border-border/50">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 px-2 py-1 text-left font-mono text-xs text-muted-foreground hover:bg-accent/40"
      >
        {open ? (
          <ChevronDown aria-hidden className="size-3 shrink-0" />
        ) : (
          <ChevronRight aria-hidden className="size-3 shrink-0" />
        )}
        <span aria-hidden>▸</span>
        {label}
      </button>
      {open ? (
        <div className="flex flex-col gap-1.5 border-t border-border/50 bg-background/60 p-2">
          {entry.toolInput ? <ToolDetailBlock label="Input" value={entry.toolInput} /> : null}
          {entry.toolOutput ? <ToolDetailBlock label="Output" value={entry.toolOutput} /> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Newest entry at the bottom; auto-follows only while the agent is live so a
 * settled transcript never jumps under a reader who scrolled up to read it. */
function AgentTranscript({
  agent,
  workspaceRoot,
}: {
  agent: RuntimeSubagent;
  workspaceRoot: string | undefined;
}) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const live = isActiveSubagentStatus(agent.status);

  useEffect(() => {
    if (live) {
      bottomRef.current?.scrollIntoView({ block: "end" });
    }
  }, [agent.transcript.length, live]);

  if (agent.transcript.length === 0) {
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
        {agent.transcript.map((entry, index) =>
          entry.kind === "tool" ? (
            <ToolTranscriptRow key={`tool_${entry.at}_${index}`} entry={entry} />
          ) : (
            <NoteRow key={`note_${entry.at}_${index}`} note={entry} cwd={workspaceRoot} />
          ),
        )}
        <div ref={bottomRef} />
      </div>
    </ScrollArea>
  );
}

export function AgentDetailView({
  agent,
  workspaceRoot,
  onBack,
  onStop,
}: {
  agent: RuntimeSubagent;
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
      <AgentTranscript agent={agent} workspaceRoot={workspaceRoot} />
    </div>
  );
}
