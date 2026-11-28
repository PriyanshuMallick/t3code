# Message composer

Messages can contain up to 120,000 characters. If a draft is longer, T3 Code keeps it in the
composer and shows how many characters need to be removed. Shorten the draft or split it into
multiple messages, then send again in the same thread.

You can attach images up to 10 MB. On servers that support file uploads, you can also
attach text files, PDFs, ZIP archives, and other files. Each file can be up to the limit advertised
by the server, capped at 50 MB. Each message can contain up to eight attachments in total. Files
upload directly to the environment, where your agent can read, copy, or edit them by their file path.

Before sending, select an image attachment to open the editor. Crop, draw, add text, boxes, or
ellipses, erase marks, or cover an area with mosaic. The Crop tool shows the whole image with the crop area on
top. Drag its handles to resize it, or drag inside it to move it. On a touch screen, pinch with two
fingers to resize the crop around the point between them. Spreading them zooms in to a smaller area,
and pinching them together takes in more of the image. Double-tap or double-click any handle to reset
the crop to the whole image, and Undo brings back the previous crop. While you draw or drag, the
editor ignores other fingers on the screen. To add text, click or tap where it
should go, type, and press Enter. Drag text and shapes with the Move tool, and drag a selected shape's
handles to resize it. Choose a color from the palette or add a custom color with the plus
button, and adjust stroke thickness with the slider. With the Move tool, these controls show the
selected mark's color and thickness, and changing them restyles that mark. Text takes a color only,
and mosaic has no style. Undo reverts a restyle, and the new color or thickness also applies to
what you draw next.

Use the arrows to switch between draft images. On web and desktop, the left and right arrow keys
switch images, and Escape closes the editor. If you have unsaved changes, choose Save, Discard, or
Keep editing. Save replaces the attachment preview while keeping its original image and edit history
in the draft, so Undo and Redo remain available when you reopen it. Sending uses the saved image.
Animated images become a still image when edited.

On web and desktop, attachments upload as soon as you add them. The send button becomes available
after every upload finishes. Failed uploads can be retried or removed. On mobile, the **+** control
offers Photos, and adds Files when the connected server supports file uploads. You can share a file
into T3 Code from any app through the system share sheet. Mobile uploads happen when the message
sends, so queued messages keep their files until they deliver. Select a received file on mobile
to save it or open it in another app through the system share sheet.

On web and desktop, select a video attachment before or after sending to play it with the browser's
built-in controls. Playback depends on the video formats and codecs that the browser supports.

On web and desktop, if you reload before a file finishes uploading, the draft keeps the file's name
and shows **Attach again** next to it. Attach the file again or remove it, then send.

On web and desktop, HEIC and HEIF photos are automatically converted to JPEG when you drag them into
the composer or paste them into a message.

On mobile, the model picker shows each OpenCode model's upstream provider, such as Anthropic,
GitHub Copilot, or OpenCode Zen, beneath its name. Search by that provider name to narrow the list
when starting a thread or changing an existing thread's model.

## Prompt stash

Use the default shortcut, `Cmd+S` on macOS or `Ctrl+S` on Windows and Linux, to stash the current
prompt and its attachments after all file uploads finish. Restore the entry later from the stash
menu. Stashes that contain files must be restored in the environment where those files were
uploaded. Stashed files stay uploaded on the server for 24 hours. If you restore an entry after
that, the file comes back with **Attach again** next to it. Attach the file again or remove it, then
send.

## Commands and skills

Type `/` to open the command menu. Type `$` to find and add a skill. Skill rows show their source,
such as System, Personal, Project, or App.

On mobile, these menus are available on the **New task** screen before you start a thread. They
use the skills and commands from the selected environment and provider.

By default, the `/` menu includes skills. To keep this menu command-only, turn off **Show skills in
slash menu** in **Settings → General**. Skill results use the `/skill:Skill Name` label and add the
same `$name` skill token to your message. The original skill name remains searchable. If the provider
also reports that skill as a native slash command, T3 Code hides the duplicate native entry and keeps
the `/skill:Skill Name` label.

On desktop, press `Cmd+Enter` on macOS or `Ctrl+Enter` on Windows and Linux from a new thread to
start it in the background. T3 Code opens another new thread and shows an **Open** action for the
thread that started. The new thread keeps the selected workspace mode and base branch. If **New
worktree** is selected, each background thread creates its own worktree.
