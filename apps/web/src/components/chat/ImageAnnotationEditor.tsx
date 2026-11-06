import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  CircleIcon,
  CropIcon,
  PencilIcon,
  SquareIcon,
  TypeIcon,
  Undo2Icon,
  Redo2Icon,
  XIcon,
} from "lucide-react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
  annotatedImageSvg,
  imageMarkSvg,
  imageSelection,
  type AnnotationTool,
  type ImageEdits,
  type ImageMark,
  type ImagePoint,
} from "@t3tools/client-runtime/image-annotation";
import { PROVIDER_SEND_TURN_MAX_IMAGE_BYTES } from "@t3tools/contracts";
import type { ComposerImageAttachment } from "../../composerDraftStore";
import { prepareImageForAttachment } from "../../lib/imageCompression";
import { readFileAsDataUrl } from "../ChatView.logic";
import { Button } from "../ui/button";
import { Dialog, DialogPortal, DialogViewport, DialogTitle } from "../ui/dialog";
import "./ImageAnnotationEditor.css";
import { Input } from "../ui/input";
import { ToggleGroup, Toggle } from "../ui/toggle-group";

const tools = [
  { value: "crop", label: "Crop", icon: CropIcon },
  { value: "box", label: "Box", icon: SquareIcon },
  { value: "circle", label: "Circle", icon: CircleIcon },
  { value: "draw", label: "Draw", icon: PencilIcon },
  { value: "text", label: "Text", icon: TypeIcon },
] as const;
const colors = [
  { name: "Red", value: "#ef4444" },
  { name: "Blue", value: "#3b82f6" },
  { name: "Yellow", value: "#facc15" },
  { name: "White", value: "#ffffff" },
];

export function ImageAnnotationEditor({
  image,
  onSave,
  onClose,
}: {
  image: ComposerImageAttachment;
  onSave: (file: File) => void;
  onClose: () => void;
}) {
  const [source, setSource] = useState<{ url: string; width: number; height: number } | null>(null);
  const [history, setHistory] = useState<ImageEdits[]>([]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [tool, setTool] = useState<AnnotationTool>("draw");
  const [color, setColor] = useState("#ef4444");
  const [text, setText] = useState("");
  const [textAnchor, setTextAnchor] = useState<{
    point: ImagePoint;
    left: number;
    top: number;
  } | null>(null);
  const [pending, setPending] = useState<ImageMark | null>(null);
  const [selection, setSelection] = useState<ReturnType<typeof imageSelection> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const gesture = useRef<{ start: ImagePoint; points: ImagePoint[]; pointerId: number } | null>(
    null,
  );
  const edits = history[historyIndex];

  function commit(next: ImageEdits) {
    setHistory([...history.slice(0, historyIndex + 1), next]);
    setHistoryIndex(historyIndex + 1);
  }

  function placeText() {
    if (edits && textAnchor && text.trim())
      commit({
        ...edits,
        marks: [
          ...edits.marks,
          { tool: "text", color, point: textAnchor.point, text: text.trim() },
        ],
      });
    setTextAnchor(null);
    setText("");
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const url = await readFileAsDataUrl(image.file);
        const decoded = new Image();
        decoded.src = url;
        await decoded.decode();
        if (cancelled) return;
        setSource({ url, width: decoded.naturalWidth, height: decoded.naturalHeight });
        setHistory([
          {
            crop: { x: 0, y: 0, width: decoded.naturalWidth, height: decoded.naturalHeight },
            marks: [],
          },
        ]);
      } catch {
        if (!cancelled) setError("Could not open this image for editing.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [image.file]);

  function point(event: PointerEvent<SVGSVGElement>): ImagePoint {
    const mapped = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      event.currentTarget.getScreenCTM()!.inverse(),
    );
    const crop = edits!.crop;
    return {
      x: Math.max(crop.x, Math.min(crop.x + crop.width, mapped.x)),
      y: Math.max(crop.y, Math.min(crop.y + crop.height, mapped.y)),
    };
  }

  function finishGesture(event: PointerEvent<SVGSVGElement>) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId || !edits) return;
    const end = point(event);
    const region = imageSelection(active.start, end, edits.crop);
    if (tool === "crop") {
      if (region.width >= 2 && region.height >= 2) commit({ ...edits, crop: region });
    } else if (tool === "draw") {
      const mark: ImageMark = { tool, color, points: [...active.points, end] };
      commit({ ...edits, marks: [...edits.marks, mark] });
    } else if ((tool === "box" || tool === "circle") && region.width >= 2 && region.height >= 2) {
      commit({ ...edits, marks: [...edits.marks, { tool, color, region }] });
    }
    gesture.current = null;
    setPending(null);
    setSelection(null);
    event.currentTarget.releasePointerCapture(event.pointerId);
  }

  async function save() {
    if (
      !source ||
      !edits ||
      saving ||
      gesture.current ||
      (historyIndex === 0 && !(textAnchor && text.trim()))
    )
      return;
    setSaving(true);
    setError(null);
    let url: string | undefined;
    try {
      const savedEdits: ImageEdits =
        textAnchor && text.trim()
          ? {
              ...edits,
              marks: [
                ...edits.marks,
                { tool: "text", color, point: textAnchor.point, text: text.trim() },
              ],
            }
          : edits;
      const svg = annotatedImageSvg(source.url, source.width, source.height, savedEdits);
      url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      const rendered = new Image();
      rendered.src = url;
      await rendered.decode();
      const canvas = document.createElement("canvas");
      canvas.width = edits.crop.width;
      canvas.height = edits.crop.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not render the edited image.");
      context.drawImage(rendered, 0, 0);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (value) =>
            value ? resolve(value) : reject(new Error("Could not save the edited image.")),
          "image/png",
        ),
      );
      const file = new File([blob], `${image.name.replace(/\.[^.]+$/, "")}-edited.png`, {
        type: "image/png",
      });
      const prepared = await prepareImageForAttachment(file, PROVIDER_SEND_TURN_MAX_IMAGE_BYTES);
      if (!prepared.ok)
        throw new Error("The edited image is too large to attach. Try cropping it.");
      onSave(prepared.file);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the edited image.");
    } finally {
      if (url) URL.revokeObjectURL(url);
      setSaving(false);
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        event.stopPropagation();
        void save();
      } else if (event.key.toLowerCase() === "z" && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        event.stopPropagation();
        if (!saving)
          setHistoryIndex((index) =>
            event.shiftKey ? Math.min(history.length - 1, index + 1) : Math.max(0, index - 1),
          );
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [save, saving, history.length]);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogPortal>
        <DialogViewport className="block p-0">
          <DialogPrimitive.Popup
            className="image-annotation-editor flex h-dvh w-full flex-col outline-none"
            onKeyDown={(event) => event.stopPropagation()}
          >
            <DialogTitle className="sr-only">Edit image</DialogTitle>
            <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-7 sm:py-5">
              <Button
                variant="ghost"
                size="icon-lg"
                className="rounded-full"
                aria-label="Cancel image editing"
                title="Cancel"
                onClick={onClose}
                disabled={saving}
              >
                <XIcon />
              </Button>
              <ToggleGroup
                value={[tool]}
                onValueChange={(values) => {
                  const next = tools.find((entry) => entry.value === values[0]);
                  if (next) {
                    placeText();
                    setTool(next.value);
                  }
                }}
                disabled={saving}
                aria-label="Image tools"
                className="order-3 w-full justify-center gap-3 sm:order-none sm:w-auto"
                size="lg"
              >
                {tools.map(({ value, label, icon: Icon }) => (
                  <Toggle
                    key={value}
                    value={value}
                    aria-label={label}
                    title={label}
                    className="rounded-full"
                  >
                    <Icon />
                  </Toggle>
                ))}
              </ToggleGroup>
              <div className="flex items-center gap-2 sm:gap-3">
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className="rounded-full"
                  title="Undo"
                  aria-label="Undo"
                  onClick={() => setHistoryIndex(historyIndex - 1)}
                  disabled={historyIndex === 0 || saving}
                >
                  <Undo2Icon />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  className="rounded-full"
                  title="Redo"
                  aria-label="Redo"
                  onClick={() => setHistoryIndex(historyIndex + 1)}
                  disabled={historyIndex >= history.length - 1 || saving}
                >
                  <Redo2Icon />
                </Button>
                <Button
                  variant="secondary"
                  className="rounded-full px-6"
                  onClick={() => void save()}
                  disabled={
                    (historyIndex === 0 && !(textAnchor && text.trim())) ||
                    saving ||
                    gesture.current !== null
                  }
                >
                  {saving ? "Saving..." : "Save"}
                </Button>
              </div>
            </header>
            <div className="flex min-h-0 flex-1 items-center justify-center px-5 py-4 sm:px-16 sm:py-6">
              {source && edits ? (
                <svg
                  role="img"
                  aria-label="Image editing canvas"
                  viewBox={`${edits.crop.x} ${edits.crop.y} ${edits.crop.width} ${edits.crop.height}`}
                  width={edits.crop.width}
                  height={edits.crop.height}
                  className="h-full w-full touch-none select-none cursor-crosshair"
                  onPointerDown={(event) => {
                    if (saving || event.button !== 0 || gesture.current) return;
                    event.preventDefault();
                    const start = point(event);
                    if (tool === "text") {
                      setTextAnchor({
                        point: start,
                        left: Math.max(16, Math.min(window.innerWidth - 256, event.clientX)),
                        top: Math.min(window.innerHeight - 144, event.clientY),
                      });
                      return;
                    }
                    event.currentTarget.setPointerCapture(event.pointerId);
                    gesture.current = { start, points: [start], pointerId: event.pointerId };
                  }}
                  onPointerMove={(event) => {
                    const active = gesture.current;
                    if (!active || active.pointerId !== event.pointerId) return;
                    const end = point(event);
                    if (tool === "draw") {
                      active.points.push(end);
                      setPending({ tool, color, points: [...active.points] });
                    } else {
                      const region = imageSelection(active.start, end, edits.crop);
                      if (tool === "crop") setSelection(region);
                      else if (tool === "box" || tool === "circle")
                        setPending({ tool, color, region });
                    }
                  }}
                  onPointerUp={finishGesture}
                  onPointerCancel={() => {
                    gesture.current = null;
                    setPending(null);
                    setSelection(null);
                  }}
                >
                  <image href={source.url} width={source.width} height={source.height} />
                  <g
                    dangerouslySetInnerHTML={{
                      __html: [...edits.marks, ...(pending ? [pending] : [])]
                        .map((mark) => imageMarkSvg(mark, source.width, source.height))
                        .join(""),
                    }}
                  />
                  {selection && (
                    <rect
                      {...selection}
                      fill="white"
                      fillOpacity={0.15}
                      stroke="white"
                      strokeWidth={Math.max(2, source.width / 500)}
                      strokeDasharray={`${source.width / 100} ${source.width / 200}`}
                    />
                  )}
                </svg>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {error ? "Image unavailable" : "Opening image..."}
                </p>
              )}
            </div>
            <footer className="flex shrink-0 flex-col items-center justify-center gap-5 px-5 pb-7 pt-4 sm:pb-9">
              {tool === "text" && textAnchor && (
                <Input
                  key={`${textAnchor.left}:${textAnchor.top}`}
                  autoFocus
                  aria-label="Annotation text"
                  placeholder="Type text"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  disabled={saving}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      placeText();
                    }
                  }}
                  className="absolute w-60 border-white/40"
                  style={{ left: textAnchor.left, top: textAnchor.top, color }}
                />
              )}
              {tool === "text" && !textAnchor && (
                <p className="text-xs text-muted-foreground">Click the image to add text</p>
              )}
              {tool !== "crop" ? (
                <div className="flex items-center gap-3" role="group" aria-label="Annotation color">
                  {colors.map((entry) => (
                    <button
                      key={entry.value}
                      type="button"
                      aria-label={entry.name}
                      aria-pressed={color === entry.value}
                      disabled={saving}
                      className="size-6 rounded-full border border-white/15 outline-offset-4 focus-visible:outline-2 aria-pressed:outline-2 aria-pressed:outline-white/70"
                      style={{ backgroundColor: entry.value }}
                      onClick={() => setColor(entry.value)}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Drag over the area to keep</p>
              )}
              {error && (
                <p role="alert" className="text-sm">
                  {error}
                </p>
              )}
            </footer>
          </DialogPrimitive.Popup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  );
}
