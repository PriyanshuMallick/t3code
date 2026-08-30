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

function TranscriptEntryRow({ entry }: { entry: SubagentTranscriptEntry }) {
  if (entry.kind === "thinking") {
    return <p className="whitespace-pre-wrap text-xs italic text-muted-foreground">{entry.text}</p>;
  }
  if (entry.kind === "tool") {
    return (
      <p className="whitespace-pre-wrap font-mono text-[.7rem] text-muted-foreground">
        ▸ {entry.text}
      </p>
    );
  }
  return <p className="whitespace-pre-wrap text-sm text-foreground">{entry.text}</p>;
}

/** Newest entry at the bottom; auto-follows only while the agent is live so a
 * settled transcript never jumps under a reader who scrolled up to read it. */
function AgentTranscript({ agent }: { agent: RuntimeSubagent }) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const live = isActiveSubagentStatus(agent.status);
  const entryCount = agent.transcript.length;

  useEffect(() => {
    if (live) {
      bottomRef.current?.scrollIntoView({ block: "end" });
    }
  }, [entryCount, live]);

  if (agent.transcript.length === 0) {
    return <p className="px-2 py-3 text-xs text-muted-foreground">No transcript yet.</p>;
  }

  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col gap-2 p-2">
        {agent.transcript.map((entry, index) => (
          <TranscriptEntryRow key={`${entry.at}_${index}`} entry={entry} />
        ))}
        <div ref={bottomRef} />
      </div>
    </ScrollArea>
  );
}

export function AgentDetailView({
  agent,
  onBack,
}: {
  agent: RuntimeSubagent;
  onBack: () => void;
}) {
  const visuals = STATUS_VISUALS[agent.status];
  const role = subagentRoleLabel(agent);
  const modelLabel = formatSubagentModelLabel(agent.model, agent.effort);
  const metrics = subagentUsageMetrics(agent);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-1.5 border-b border-border/60 px-1.5 py-1.5">
        <Button size="icon-sm" variant="ghost-muted" onClick={onBack} aria-label="Back to agents">
          <ArrowLeft aria-hidden className="size-4" />
        </Button>
        <StatusDot status={agent.status} />
        <span className="min-w-0 truncate text-sm font-medium">{agent.title}</span>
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
      <AgentTranscript agent={agent} />
    </div>
  );
}
