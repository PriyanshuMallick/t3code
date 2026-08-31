# Agents panel

When a provider spawns subagents to handle complex work, T3 Code tracks them in the Agents panel. You can click or tap a subagent to see its prompt, the work it performed, and performance metrics.

## Opening the Agents panel

**Web and desktop**: Open the **Agents** tab in the right panel while viewing a thread.

**Mobile**: Open the thread's header menu and tap **Agents**.

The panel groups subagents and background shells into two collapsible sections:

- **Working**: subagents currently processing or waiting. Expanded by default.
- **Settled**: completed subagents, including those that failed or were interrupted. Collapsed by default; the count stays visible.

Each section header shows the number of subagents in that state. Empty sections do not appear.

## Clearing settled agents

The **Clear** button on the Settled section header hides the subagents that were settled at the time you clicked it. This is useful when the panel grows crowded during long work.

New subagents that settle after you clear still appear in Settled.

To undo the clear, use **Show cleared (N)**. Clearing is per-thread and does not persist across page reloads.

## Viewing agent details

Click or tap a subagent in either section to open its detail view. You see:

- **Prompt**: the instruction the subagent was given.
- **Transcript**: a live log of the subagent's output, including:
  - **Text**: the subagent's responses and messages.
  - **Thinking**: (Claude only) the subagent's internal reasoning before responding.
  - **Tool calls**: actions the subagent took, like running code or querying APIs.
- **Metrics**: the model used, current status, token count, and elapsed time.

Transcript entries appear as the subagent runs, and tool calls expand to show their input and output like in the main chat. Settled agents keep their transcripts. If the transcript grows large, older entries are dropped to keep it performant.

While a subagent is working, a **Stop** button in its detail view ends just that agent without touching the rest of the turn. Stopping is supported for Claude, Codex, and OpenCode.

## Provider support

Transcript detail varies by provider:

- **Claude**: Full transcript support (text, thinking, and tool calls).
- **Codex**: Completed work and reasoning only.
- **OpenCode**: Completed text and reasoning only.
- **Cursor** and **Grok**: these providers do not report subagent activity, so the panel stays empty.

If a subagent in the roster does not show details, its provider does not expose that data.
