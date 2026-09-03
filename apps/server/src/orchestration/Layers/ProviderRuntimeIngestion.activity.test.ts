import {
  EventId,
  ProviderDriverKind,
  RuntimeTaskId,
  ThreadId,
  type ProviderRuntimeEvent,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { runtimeEventToActivities } from "./ProviderRuntimeIngestion.ts";

const base = {
  provider: ProviderDriverKind.make("codex"),
  createdAt: "2026-08-06T00:00:00.000Z",
  threadId: ThreadId.make("thread-1"),
};

describe("runtimeEventToActivities task progress", () => {
  it("persists usage independently from replaceable activity", () => {
    const taskId = RuntimeTaskId.make("agent-1");
    const usageOnly = {
      ...base,
      type: "task.progress",
      eventId: EventId.make("evt-usage"),
      payload: {
        taskId,
        description: "Agent one",
        typedUsage: { totalTokens: 73_700_000 },
      },
    } satisfies ProviderRuntimeEvent;
    const command = {
      ...base,
      type: "task.progress",
      eventId: EventId.make("evt-command"),
      payload: {
        taskId,
        description: "Agent one",
        summary: "Running tests",
        lastToolName: "exec_command",
      },
    } satisfies ProviderRuntimeEvent;

    const usageActivities = runtimeEventToActivities(usageOnly);
    const commandActivities = runtimeEventToActivities(command);

    expect(usageActivities.map((activity) => activity.id)).toEqual(["task-usage:thread-1:agent-1"]);
    expect(commandActivities.map((activity) => activity.id)).toEqual([
      "task-progress:thread-1:agent-1",
    ]);
    const usagePayload = usageActivities[0]?.payload as Record<string, unknown> | undefined;
    expect(usagePayload?.typedUsage).toEqual({ totalTokens: 73_700_000 });
    expect(usagePayload?.usageSnapshot).toBe(true);
  });

  it("splits combined progress and usage into their independent snapshots", () => {
    const event = {
      ...base,
      type: "task.progress",
      eventId: EventId.make("evt-combined"),
      payload: {
        taskId: RuntimeTaskId.make("agent-2"),
        description: "Agent two",
        summary: "Inspecting the panel",
        typedUsage: { totalTokens: 4_200, toolUses: 7 },
        status: "running",
      },
    } satisfies ProviderRuntimeEvent;

    const activities = runtimeEventToActivities(event);
    const progressPayload = activities[0]?.payload as Record<string, unknown>;
    const usagePayload = activities[1]?.payload as Record<string, unknown>;

    expect(activities.map((activity) => activity.id)).toEqual([
      "task-progress:thread-1:agent-2",
      "task-usage:thread-1:agent-2",
    ]);
    expect(progressPayload.summary).toBe("Inspecting the panel");
    expect(progressPayload.status).toBe("running");
    expect(progressPayload).not.toHaveProperty("typedUsage");
    expect(usagePayload.typedUsage).toEqual({ totalTokens: 4_200, toolUses: 7 });
    expect(usagePayload.usageSnapshot).toBe(true);
    expect(usagePayload).not.toHaveProperty("status");
  });
});
describe("runtimeEventToActivities task.started", () => {
  it("carries the launch prompt through to the activity payload", () => {
    const event = {
      ...base,
      type: "task.started",
      eventId: EventId.make("evt-task-started-prompt"),
      payload: {
        taskId: RuntimeTaskId.make("agent-3"),
        taskType: "general",
        description: "Investigate flaky test",
        prompt: "Investigate why apps/server/src/foo.test.ts is flaky and fix it.",
      },
    } satisfies ProviderRuntimeEvent;

    const activities = runtimeEventToActivities(event);

    expect(activities).toHaveLength(1);
    const payload = activities[0]?.payload as Record<string, unknown>;
    expect(payload.prompt).toBe("Investigate why apps/server/src/foo.test.ts is flaky and fix it.");
  });

  it("omits prompt when the event carries none", () => {
    const event = {
      ...base,
      type: "task.started",
      eventId: EventId.make("evt-task-started-no-prompt"),
      payload: {
        taskId: RuntimeTaskId.make("agent-4"),
        taskType: "general",
        description: "Investigate flaky test",
      },
    } satisfies ProviderRuntimeEvent;

    const activities = runtimeEventToActivities(event);

    const payload = activities[0]?.payload as Record<string, unknown>;
    expect(payload).not.toHaveProperty("prompt");
  });
});

describe("runtimeEventToActivities task.note", () => {
  it("persists an append-only row keyed by event id, un-truncated at 8000 chars, off the parent timeline", () => {
    const text = "a".repeat(8_000);
    const event = {
      ...base,
      type: "task.note",
      eventId: EventId.make("evt-task-note-1"),
      payload: {
        taskId: RuntimeTaskId.make("agent-5"),
        noteKind: "text",
        text,
      },
    } satisfies ProviderRuntimeEvent;

    const activities = runtimeEventToActivities(event);

    expect(activities).toHaveLength(1);
    const activity = activities[0]!;
    expect(activity.id).toBe("evt-task-note-1");
    expect(activity.kind).toBe("task.note");
    expect(activity.tone).toBe("info");
    expect(activity.summary).toBe("Agent note");
    const payload = activity.payload as Record<string, unknown>;
    expect(payload.taskId).toBe("agent-5");
    expect(payload.noteKind).toBe("text");
    expect(payload.text).toBe(text);
    expect((payload.text as string).length).toBe(8_000);
    expect(payload.timelineBypass).toBe(true);
  });

  it("passes a tool note's name, input, and output through untouched", () => {
    const toolInput = `{"command":"${"x".repeat(1_950)}`;
    const event = {
      ...base,
      type: "task.note",
      eventId: EventId.make("evt-task-note-tool"),
      payload: {
        taskId: RuntimeTaskId.make("agent-7"),
        noteKind: "tool",
        text: "Bash",
        toolName: "Bash",
        toolInput,
        toolOutput: "ERROR: command not found",
      },
    } satisfies ProviderRuntimeEvent;

    const activities = runtimeEventToActivities(event);

    expect(activities).toHaveLength(1);
    const payload = activities[0]?.payload as Record<string, unknown>;
    expect(payload.noteKind).toBe("tool");
    expect(payload.toolName).toBe("Bash");
    expect(payload.toolInput).toBe(toolInput);
    expect(payload.toolOutput).toBe("ERROR: command not found");
    expect(payload.timelineBypass).toBe(true);
  });

  it("omits tool fields for narration notes", () => {
    const event = {
      ...base,
      type: "task.note",
      eventId: EventId.make("evt-task-note-text-only"),
      payload: {
        taskId: RuntimeTaskId.make("agent-8"),
        noteKind: "text",
        text: "Reading the schema",
      },
    } satisfies ProviderRuntimeEvent;

    const payload = runtimeEventToActivities(event)[0]?.payload as Record<string, unknown>;

    expect(payload).not.toHaveProperty("toolName");
    expect(payload).not.toHaveProperty("toolInput");
    expect(payload).not.toHaveProperty("toolOutput");
  });

  it("labels a thinking note distinctly and keeps each note's id unique", () => {
    const first = {
      ...base,
      type: "task.note",
      eventId: EventId.make("evt-task-note-2"),
      payload: {
        taskId: RuntimeTaskId.make("agent-6"),
        noteKind: "thinking",
        text: "Considering approach A vs B",
      },
    } satisfies ProviderRuntimeEvent;
    const second = {
      ...base,
      type: "task.note",
      eventId: EventId.make("evt-task-note-3"),
      payload: {
        taskId: RuntimeTaskId.make("agent-6"),
        noteKind: "thinking",
        text: "Settled on approach A",
      },
    } satisfies ProviderRuntimeEvent;

    const firstActivities = runtimeEventToActivities(first);
    const secondActivities = runtimeEventToActivities(second);

    expect(firstActivities[0]?.summary).toBe("Agent thinking");
    expect(firstActivities[0]?.id).not.toBe(secondActivities[0]?.id);
    expect(firstActivities[0]?.id).toBe("evt-task-note-2");
    expect(secondActivities[0]?.id).toBe("evt-task-note-3");
  });
});

describe("runtimeEventToActivities tool streaming persistence", () => {
  const accumulatedStdout = [
    "first line of output",
    ...Array.from({ length: 500 }, (_, index) => `Capturing frame ${index}/9028`),
  ].join("\n");
  const streamingData = {
    toolCallId: "tool-call-1",
    kind: "execute",
    command: "blender --render",
    rawOutput: { stdout: accumulatedStdout },
    content: [{ type: "content", content: { type: "text", text: accumulatedStdout } }],
  };

  it("persists tool.updated with the wire projection of data, not the accumulated stream", () => {
    const event = {
      ...base,
      type: "item.updated",
      eventId: EventId.make("evt-tool-streaming-updated"),
      payload: {
        itemType: "command_execution",
        status: "inProgress",
        title: "Render",
        detail: accumulatedStdout,
        data: streamingData,
      },
    } satisfies ProviderRuntimeEvent;

    const activities = runtimeEventToActivities(event);

    expect(activities).toHaveLength(1);
    const payload = activities[0]?.payload as Record<string, unknown>;
    const data = payload.data as Record<string, unknown>;
    expect(payload.status).toBe("inProgress");
    expect(data.toolCallId).toBe("tool-call-1");
    expect(data.command).toBe("blender --render");
    expect(data.rawOutput).toEqual({ content: "first line of output" });
    expect(data.content).toBeUndefined();
    expect(JSON.stringify(data).length).toBeLessThan(1_000);
  });

  it("persists the full terminal payload on tool.completed", () => {
    const event = {
      ...base,
      type: "item.completed",
      eventId: EventId.make("evt-tool-streaming-completed"),
      payload: {
        itemType: "command_execution",
        status: "completed",
        title: "Render",
        data: streamingData,
      },
    } satisfies ProviderRuntimeEvent;

    const activities = runtimeEventToActivities(event);

    expect(activities).toHaveLength(1);
    const payload = activities[0]?.payload as Record<string, unknown>;
    expect(payload.data).toEqual(streamingData);
  });
});
