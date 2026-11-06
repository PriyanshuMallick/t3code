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
  MousePointer2Icon,
  EraserIcon,
  Grid2X2Icon,
  PlusIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "lucide-react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import {
  annotatedImageSvg,
  imageMarkSvg,
  imageMarkBounds,
  imageMarkAtPoint,
  imageAnnotationColors,
  applyImageGesture,
  packImageHistory,
  unpackImageHistory,
  mosaicGridSize,
  mosaicGridColors,
  type AnnotationTool,
  type ImageAnnotationDocument,
  type ImageEdits,
  type ImageGesture,
  type ImagePoint,
  type MosaicGrid,
} from "@t3tools/client-runtime/image-annotation";
import { PROVIDER_SEND_TURN_MAX_IMAGE_BYTES } from "@t3tools/contracts";
import type { ComposerImageAttachment } from "../../composerDraftStore";
import { prepareImageForAttachment } from "../../lib/imageCompression";
import { readFileAsDataUrl } from "../ChatView.logic";
import { Button } from "../ui/button";
import { Dialog, DialogPortal, DialogViewport, DialogTitle } from "../ui/dialog";
import {
  AlertDialog,
  AlertDialogPopup,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from "../ui/alert-dialog";
import { Input } from "../ui/input";
import { ToggleGroup, Toggle } from "../ui/toggle-group";
import "./ImageAnnotationEditor.css";

const tools = [
  { value: "select", label: "Move", icon: MousePointer2Icon },
  { value: "crop", label: "Crop", icon: CropIcon },
  { value: "box", label: "Box", icon: SquareIcon },
  { value: "circle", label: "Circle", icon: CircleIcon },
  { value: "draw", label: "Draw", icon: PencilIcon },
  { value: "text", label: "Text", icon: TypeIcon },
  { value: "erase", label: "Eraser", icon: EraserIcon },
  { value: "mosaic", label: "Mosaic", icon: Grid2X2Icon },
] as const;
type LeaveAction = "close" | -1 | 1;

export function ImageAnnotationEditor({
  image,
  imageIndex,
  imageCount,
  onSave,
  onClose,
  onNavigate,
}: {
  image: ComposerImageAttachment;
  imageIndex: number;
  imageCount: number;
  onSave: (file: File, document: ImageAnnotationDocument, direction?: -1 | 1) => void;
  onClose: () => void;
  onNavigate: (direction: -1 | 1) => void;
}) {
  const [source, setSource] = useState<{ url: string; width: number; height: number } | null>(null);
  const [grid, setGrid] = useState<MosaicGrid | null>(null);
  const [history, setHistory] = useState<ImageEdits[]>([]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [tool, setTool] = useState<AnnotationTool>("select");
  const [color, setColor] = useState("#ef4444");
  const [customColors, setCustomColors] = useState<string[]>([]);
  const [thickness, setThickness] = useState(4);
  const [text, setText] = useState("");
  const [textAnchor, setTextAnchor] = useState<{
    point: ImagePoint;
    left: number;
    top: number;
  } | null>(null);
  const [pending, setPending] = useState<ImageEdits | null>(null);
  const [selected, setSelected] = useState(-1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaveAction, setLeaveAction] = useState<LeaveAction | null>(null);
  const gesture = useRef<(ImageGesture & { pointerId: number }) | null>(null);
  const savedEdits = useRef<ImageEdits | null>(null);
  const colorInput = useRef<HTMLInputElement | null>(null);
  const edits = history[historyIndex];
  const displayed = pending ?? edits;
  const dirty = !!edits && (edits !== savedEdits.current || !!(textAnchor && text.trim()));

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const document = image.annotationDocument;
        const url = document?.sourceDataUrl ?? (await readFileAsDataUrl(image.file));
        const decoded = new Image();
        decoded.src = url;
        await decoded.decode();
        if (cancelled) return;
        const width = decoded.naturalWidth,
          height = decoded.naturalHeight;
        const restored = document ? unpackImageHistory(document) : [];
        const nextHistory = restored.length
          ? restored
          : [{ crop: { x: 0, y: 0, width, height }, marks: [] }];
        const index = document
          ? Math.max(0, Math.min(Math.trunc(document.index), nextHistory.length - 1))
          : 0;
        savedEdits.current = nextHistory[index]!;
        setHistory(nextHistory);
        setHistoryIndex(index);
        setCustomColors(document ? [...document.customColors] : []);
        setSource({ url, width, height });
        const dimensions = mosaicGridSize(width, height);
        const canvas = window.document.createElement("canvas");
        canvas.width = dimensions.columns;
        canvas.height = dimensions.rows;
        const context = canvas.getContext("2d");
        if (context) {
          context.drawImage(decoded, 0, 0, canvas.width, canvas.height);
          setGrid({
            ...dimensions,
            colors: mosaicGridColors(context.getImageData(0, 0, canvas.width, canvas.height).data),
          });
        }
      } catch {
        if (!cancelled) setError("Could not open this image for editing.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [image.file, image.annotationDocument]);

  function commit(next: ImageEdits) {
    if (next === edits) return;
    setHistory([...history.slice(0, historyIndex + 1), next]);
    setHistoryIndex(historyIndex + 1);
  }
  function changeHistory(index: number) {
    setHistoryIndex(index);
    setSelected(-1);
    setTextAnchor(null);
    setText("");
  }
  function placeText() {
    if (edits && textAnchor && text.trim()) {
      commit({
        ...edits,
        marks: [
          ...edits.marks,
          { tool: "text", color, point: textAnchor.point, text: text.trim() },
        ],
      });
      setSelected(edits.marks.length);
      setTool("select");
    }
    setTextAnchor(null);
    setText("");
  }
  function leave(action: LeaveAction) {
    if (action === "close") onClose();
    else onNavigate(action);
  }
  function requestLeave(action: LeaveAction) {
    if (saving || gesture.current) return;
    if (dirty) setLeaveAction(action);
    else leave(action);
  }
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
    if (!active || active.pointerId !== event.pointerId) return;
    const next = applyImageGesture(active, point(event), grid);
    commit(next);
    if (active.tool === "box" || active.tool === "circle" || active.tool === "mosaic") {
      setSelected(next === active.before ? -1 : next.marks.length - 1);
      setTool("select");
    }
    gesture.current = null;
    setPending(null);
    event.currentTarget.releasePointerCapture(event.pointerId);
  }
  async function save(direction?: -1 | 1) {
    if (!source || !edits || saving || gesture.current) return;
    if (!dirty) {
      leave(direction ?? "close");
      return;
    }
    setSaving(true);
    setError(null);
    let url: string | undefined;
    try {
      const typed = !!(textAnchor && text.trim());
      const saved = typed
        ? {
            ...edits,
            marks: [
              ...edits.marks,
              { tool: "text" as const, color, point: textAnchor!.point, text: text.trim() },
            ],
          }
        : edits;
      const savedHistory = typed ? [...history.slice(0, historyIndex + 1), saved] : history;
      const index = typed ? historyIndex + 1 : historyIndex;
      url = URL.createObjectURL(
        new Blob([annotatedImageSvg(source.url, source.width, source.height, saved)], {
          type: "image/svg+xml",
        }),
      );
      const rendered = new Image();
      rendered.src = url;
      await rendered.decode();
      const canvas = document.createElement("canvas");
      canvas.width = saved.crop.width;
      canvas.height = saved.crop.height;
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
      const name = image.name.replace(/(?:-edited)?\.[^.]+$/, "");
      const prepared = await prepareImageForAttachment(
        new File([blob], `${name}-edited.png`, { type: "image/png" }),
        PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
      );
      if (!prepared.ok)
        throw new Error("The edited image is too large to attach. Try cropping it.");
      onSave(
        prepared.file,
        packImageHistory(
          source.url,
          source.width,
          source.height,
          savedHistory,
          index,
          customColors,
        ),
        direction,
      );
    } catch (cause) {
      setLeaveAction(null);
      setError(cause instanceof Error ? cause.message : "Could not save the edited image.");
    } finally {
      if (url) URL.revokeObjectURL(url);
      setSaving(false);
    }
  }
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (leaveAction !== null) return;
      const input = event.target instanceof HTMLInputElement;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        event.stopPropagation();
        void save();
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z" && !input) {
        event.preventDefault();
        event.stopPropagation();
        if (!saving && !gesture.current)
          changeHistory(
            event.shiftKey
              ? Math.min(history.length - 1, historyIndex + 1)
              : Math.max(0, historyIndex - 1),
          );
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        requestLeave("close");
      } else if (
        !input &&
        imageCount > 1 &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight")
      ) {
        event.preventDefault();
        event.stopPropagation();
        requestLeave(event.key === "ArrowLeft" ? -1 : 1);
      } else if (
        !input &&
        selected >= 0 &&
        (event.key === "Delete" || event.key === "Backspace") &&
        edits &&
        !saving
      ) {
        event.preventDefault();
        event.stopPropagation();
        commit({ ...edits, marks: edits.marks.filter((_, index) => index !== selected) });
        setSelected(-1);
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [
    save,
    requestLeave,
    leaveAction,
    history.length,
    historyIndex,
    selected,
    edits,
    saving,
    imageCount,
  ]);

  const bounds =
    source && displayed?.marks[selected]
      ? imageMarkBounds(displayed.marks[selected]!, source.width, source.height)
      : null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && leaveAction === null) requestLeave("close");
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
                aria-label="Close image editor"
                title="Close"
                onClick={() => requestLeave("close")}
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
                    setSelected(-1);
                  }
                }}
                disabled={saving}
                aria-label="Image tools"
                className="order-3 max-w-full gap-1 overflow-x-auto sm:order-none sm:gap-2"
                size="lg"
              >
                {tools.map(({ value, label, icon: Icon }) => (
                  <Toggle
                    key={value}
                    value={value}
                    aria-label={label}
                    title={label}
                    className="shrink-0 rounded-full"
                    disabled={value === "mosaic" && !grid}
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
                  onClick={() => changeHistory(historyIndex - 1)}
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
                  onClick={() => changeHistory(historyIndex + 1)}
                  disabled={historyIndex >= history.length - 1 || saving}
                >
                  <Redo2Icon />
                </Button>
                <Button
                  variant="secondary"
                  className="rounded-full px-6"
                  onClick={() => void save()}
                  disabled={!source || saving}
                >
                  {saving ? "Saving..." : "Save"}
                </Button>
              </div>
            </header>
            <div className="relative flex min-h-0 flex-1 items-center justify-center px-5 py-4 sm:px-16 sm:py-6">
              {source && edits && displayed ? (
                <svg
                  role="img"
                  aria-label="Image editing canvas"
                  viewBox={`${edits.crop.x} ${edits.crop.y} ${edits.crop.width} ${edits.crop.height}`}
                  width={edits.crop.width}
                  height={edits.crop.height}
                  className={`h-full w-full touch-none select-none ${tool === "select" ? "cursor-move" : "cursor-crosshair"}`}
                  onPointerDown={(event) => {
                    if (saving || event.button !== 0 || gesture.current) return;
                    event.preventDefault();
                    const start = point(event);
                    if (tool === "text") {
                      setTextAnchor({
                        point: start,
                        left: Math.max(16, Math.min(innerWidth - 256, event.clientX)),
                        top: Math.min(innerHeight - 144, event.clientY),
                      });
                      return;
                    }
                    let hit = imageMarkAtPoint(
                      edits.marks,
                      start,
                      source.width,
                      source.height,
                      Math.max(6, source.width / 150),
                    );
                    if (tool === "select") {
                      const element =
                        event.target instanceof Element
                          ? event.target.closest("[data-mark-index]")
                          : null;
                      if (element) hit = Number(element.getAttribute("data-mark-index"));
                      setSelected(hit);
                    } else setSelected(-1);
                    event.currentTarget.setPointerCapture(event.pointerId);
                    gesture.current = {
                      tool,
                      start,
                      points: [start],
                      before: edits,
                      color,
                      strokeWidth: Math.max(
                        1,
                        ((Math.min(source.width, source.height) / 200) * thickness) / 4,
                      ),
                      selected: hit,
                      width: source.width,
                      height: source.height,
                      pointerId: event.pointerId,
                    };
                    if (tool === "erase")
                      setPending(applyImageGesture(gesture.current, start, grid));
                  }}
                  onPointerMove={(event) => {
                    const active = gesture.current;
                    if (!active || active.pointerId !== event.pointerId) return;
                    const end = point(event);
                    if (active.tool === "draw") active.points.push(end);
                    setPending(applyImageGesture(active, end, grid));
                  }}
                  onPointerUp={finishGesture}
                  onPointerCancel={() => {
                    gesture.current = null;
                    setPending(null);
                  }}
                >
                  <image href={source.url} width={source.width} height={source.height} />
                  {displayed.marks.map((mark, index) => (
                    <g
                      key={index}
                      data-mark-index={index}
                      dangerouslySetInnerHTML={{
                        __html: imageMarkSvg(mark, source.width, source.height),
                      }}
                    />
                  ))}
                  {bounds && (
                    <rect
                      {...bounds}
                      pointerEvents="none"
                      fill="none"
                      stroke="white"
                      strokeWidth={Math.max(1, source.width / 700)}
                      strokeDasharray={`${source.width / 150} ${source.width / 250}`}
                    />
                  )}
                  {gesture.current?.tool === "crop" && pending && (
                    <rect
                      {...pending.crop}
                      pointerEvents="none"
                      fill="white"
                      fillOpacity={0.1}
                      stroke="white"
                      strokeWidth={Math.max(1, source.width / 700)}
                    />
                  )}
                </svg>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {error ? "Image unavailable" : "Opening image..."}
                </p>
              )}
              {imageCount > 1 && (
                <>
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className="absolute left-1 rounded-full"
                    aria-label="Previous image"
                    onClick={() => requestLeave(-1)}
                    disabled={saving}
                  >
                    <ChevronLeftIcon />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className="absolute right-1 rounded-full"
                    aria-label="Next image"
                    onClick={() => requestLeave(1)}
                    disabled={saving}
                  >
                    <ChevronRightIcon />
                  </Button>
                </>
              )}
            </div>
            <footer className="flex shrink-0 flex-col items-center justify-center gap-3 px-5 pb-5 pt-2 sm:pb-7">
              {textAnchor && (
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
              {tool === "select" && selected >= 0 && (
                <p className="text-xs text-muted-foreground">Drag the selected mark to move it</p>
              )}
              {tool === "erase" && (
                <p className="text-xs text-muted-foreground">Drag over marks to remove them</p>
              )}
              {tool === "crop" && (
                <p className="text-xs text-muted-foreground">Drag over the area to keep</p>
              )}
              {tool !== "crop" && tool !== "mosaic" && tool !== "erase" && (
                <div
                  className="flex max-w-full items-center gap-3 overflow-x-auto px-2 py-2"
                  role="group"
                  aria-label="Annotation color"
                >
                  {[
                    ...imageAnnotationColors,
                    ...customColors.map((value) => ({ name: value, value })),
                  ].map((entry) => (
                    <button
                      key={entry.value}
                      type="button"
                      aria-label={entry.name}
                      aria-pressed={color === entry.value}
                      disabled={saving}
                      className="size-6 shrink-0 rounded-full border border-white/15 outline-offset-4 focus-visible:outline-2 aria-pressed:outline-2 aria-pressed:outline-white/70"
                      style={{ backgroundColor: entry.value }}
                      onClick={() => setColor(entry.value)}
                    />
                  ))}
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Add custom color"
                    title="Add custom color"
                    className="shrink-0 rounded-full"
                    onClick={() => colorInput.current?.click()}
                    disabled={saving}
                  >
                    <PlusIcon />
                  </Button>
                  <input
                    ref={colorInput}
                    type="color"
                    aria-label="Custom color"
                    className="sr-only"
                    value={color}
                    onChange={(event) => {
                      const value = event.target.value;
                      setColor(value);
                      if (
                        ![
                          ...imageAnnotationColors.map((entry) => entry.value),
                          ...customColors,
                        ].includes(value)
                      )
                        setCustomColors([...customColors, value]);
                    }}
                  />
                </div>
              )}
              {(["draw", "box", "circle", "erase"] as AnnotationTool[]).includes(tool) && (
                <label className="flex items-center gap-3 text-xs text-muted-foreground">
                  Thickness{" "}
                  <input
                    type="range"
                    aria-label="Stroke thickness"
                    min={1}
                    max={24}
                    value={thickness}
                    onChange={(event) => setThickness(Number(event.target.value))}
                    className="w-40 accent-white"
                    disabled={saving}
                  />
                  <span className="w-5 tabular-nums">{thickness}</span>
                </label>
              )}
              {imageCount > 1 && (
                <p className="text-xs text-muted-foreground">
                  {imageIndex + 1} / {imageCount}
                </p>
              )}
              {error && (
                <p role="alert" className="text-sm">
                  {error}
                </p>
              )}
            </footer>
            <AlertDialog
              open={leaveAction !== null}
              onOpenChange={(open) => {
                if (!open && !saving) setLeaveAction(null);
              }}
            >
              <AlertDialogPopup bottomStickOnMobile={false}>
                <AlertDialogHeader>
                  <AlertDialogTitle>Save changes to this image?</AlertDialogTitle>
                  <AlertDialogDescription>Your changes have not been saved.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <Button variant="ghost" onClick={() => setLeaveAction(null)} disabled={saving}>
                    Keep editing
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      const action = leaveAction;
                      setLeaveAction(null);
                      if (action !== null) leave(action);
                    }}
                    disabled={saving}
                  >
                    Discard
                  </Button>
                  <Button
                    onClick={() =>
                      void save(
                        leaveAction === "close" || leaveAction === null ? undefined : leaveAction,
                      )
                    }
                    disabled={saving}
                  >
                    {saving ? "Saving..." : "Save"}
                  </Button>
                </AlertDialogFooter>
              </AlertDialogPopup>
            </AlertDialog>
          </DialogPrimitive.Popup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  );
}
