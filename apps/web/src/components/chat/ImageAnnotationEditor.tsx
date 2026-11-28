import {
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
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
  DropletIcon,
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
  imageMarkStrokeWidth,
  imageAnnotationColors,
  imageHandleAtPoint,
  imageHandlePoint,
  imageHandles,
  imageTextFont,
  imageTextSize,
  applyImageGesture,
  styleImageMark,
  uncropImage,
  ImageGestureTouches,
  packImageHistory,
  unpackImageHistory,
  mosaicGridSize,
  mosaicGridColors,
  type AnnotationTool,
  type ImageAnnotationDocument,
  type ImageEdits,
  type ImageGesture,
  type ImageHandle,
  type ImageMark,
  type ImagePoint,
  type ImageRegion,
  type ImageTextWidth,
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
import { ToggleGroup, Toggle } from "../ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import "./ImageAnnotationEditor.css";

const tools = [
  { value: "select", label: "Move", icon: MousePointer2Icon },
  { value: "crop", label: "Crop", icon: CropIcon },
  { value: "box", label: "Box", icon: SquareIcon },
  { value: "circle", label: "Ellipse", icon: CircleIcon },
  { value: "draw", label: "Draw", icon: PencilIcon },
  { value: "text", label: "Text", icon: TypeIcon },
  { value: "erase", label: "Eraser", icon: EraserIcon },
  { value: "mosaic", label: "Mosaic", icon: DropletIcon },
] as const;
type LeaveAction = "close" | -1 | 1;
const handleSize = 10;
// How far, in screen pixels, a touch can stray and still count as a tap.
const tapSlop = 6;
const doubleTapTime = 400;

let textCanvas: CanvasRenderingContext2D | null = null;
const textWidths = new Map<string, number>();
/** Measures text as the canvas svg draws it, cached because gestures hit-test on every frame. */
const textWidth: ImageTextWidth = (text, fontSize) => {
  const key = `${fontSize} ${text}`;
  let width = textWidths.get(key);
  if (width === undefined) {
    textCanvas ??= document.createElement("canvas").getContext("2d")!;
    textCanvas.font = `${imageTextFont.weight} ${fontSize}px ${imageTextFont.family}`;
    width = textCanvas.measureText(text).width;
    textWidths.set(key, width);
  }
  return width;
};

function IconTooltip({
  label,
  render,
  children,
}: {
  label: string;
  render: React.ReactElement;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={render}>{children}</TooltipTrigger>
      <TooltipPopup side="bottom">{label}</TooltipPopup>
    </Tooltip>
  );
}

function ResizeHandles({ region, size }: { region: ImageRegion; size: number }) {
  return imageHandles.map((handle) => {
    const at = imageHandlePoint(region, handle);
    return (
      <rect
        key={handle}
        x={at.x - size / 2}
        y={at.y - size / 2}
        width={size}
        height={size}
        fill="white"
        stroke="#181a1a"
        strokeWidth={size / 8}
        style={{ cursor: `${handle}-resize` }}
      />
    );
  });
}

/** One mark per group, so a gesture frame rebuilds the markup of only the mark it changes. */
const MarkGroup = memo(function MarkGroup({
  mark,
  index,
  width,
  height,
}: {
  mark: ImageMark;
  index: number;
  width: number;
  height: number;
}) {
  return (
    <g
      data-mark-index={index}
      dangerouslySetInnerHTML={{ __html: imageMarkSvg(mark, width, height) }}
    />
  );
});

export function ImageAnnotationEditor({
  image,
  imageIndex,
  imageCount,
  onSave,
  onClose,
  onNavigate,
  origin,
}: {
  image: ComposerImageAttachment;
  imageIndex: number;
  imageCount: number;
  onSave: (file: File, document: ImageAnnotationDocument, direction?: -1 | 1) => void;
  onClose: () => void;
  onNavigate: (direction: -1 | 1) => void;
  /** Screen rect of the clicked thumbnail, which the image expands from on open. */
  origin: DOMRect | null;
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
  const [svgSize, setSvgSize] = useState({ width: 1, height: 1 });
  const [pending, setPending] = useState<ImageEdits | null>(null);
  const [selected, setSelected] = useState(-1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaveAction, setLeaveAction] = useState<LeaveAction | null>(null);
  const gesture = useRef<ImageGesture | null>(null);
  const touches = useRef<ImageGestureTouches | null>(null);
  // The last tap on a crop handle, which a second tap on it soon after turns into a crop reset.
  const handleTap = useRef<{ handle: ImageHandle; time: number } | null>(null);
  const savedEdits = useRef<ImageEdits | null>(null);
  const lastStyle = useRef<{ edits: ImageEdits; mark: number; key: string } | null>(null);
  const colorInput = useRef<HTMLInputElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const clipId = useId();
  const edits = history[historyIndex];
  const displayed = pending ?? edits;
  const view =
    source && tool === "crop"
      ? { x: 0, y: 0, width: source.width, height: source.height }
      : edits?.crop;
  // Image units per screen pixel, so handles and text keep their on-screen size.
  const pixel = view ? Math.max(view.width / svgSize.width, view.height / svgSize.height) : 1;
  const dirty = !!edits && (edits !== savedEdits.current || !!(textAnchor && text.trim()));
  const selectedMark = tool === "select" ? edits?.marks[selected] : undefined;
  const styledMark = selectedMark?.tool === "mosaic" ? undefined : selectedMark;
  const strokedMark = styledMark?.tool === "text" ? undefined : styledMark;
  // Image units per thickness step; the slider's 1-24 scale maps to stroke width by image size.
  const strokeUnit = source ? Math.min(source.width, source.height) / 800 : 1;
  const shownColor = styledMark?.color ?? color;
  const shownThickness =
    strokedMark && source
      ? Math.max(
          1,
          Math.min(
            24,
            Math.round(imageMarkStrokeWidth(strokedMark, source.width, source.height) / strokeUnit),
          ),
        )
      : thickness;
  const showColors = ["box", "circle", "draw", "text"].includes(tool) || !!styledMark;
  const showThickness = ["box", "circle", "draw", "erase"].includes(tool) || !!strokedMark;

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

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSvgSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, [source]);

  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!origin || !svg || !view || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    // The canvas letterboxes the image, so find the image's box inside the svg, then start it
    // scaled and clipped to cover the thumbnail like the thumbnail's object-cover crop.
    const box = svg.getBoundingClientRect();
    const fit = Math.min(box.width / view.width, box.height / view.height);
    const width = view.width * fit;
    const height = view.height * fit;
    const x = (box.width - width) / 2;
    const y = (box.height - height) / 2;
    const scale = Math.max(origin.width / width, origin.height / height);
    const top = box.height / 2 - origin.height / scale / 2;
    const left = box.width / 2 - origin.width / scale / 2;
    svg.animate(
      [
        {
          transformOrigin: "50% 50%",
          transform: `translate(${origin.x + origin.width / 2 - box.x - box.width / 2}px, ${origin.y + origin.height / 2 - box.y - box.height / 2}px) scale(${scale})`,
          clipPath: `inset(${top}px ${left}px round ${10 / scale}px)`,
        },
        {
          transformOrigin: "50% 50%",
          transform: "translate(0, 0) scale(1)",
          clipPath: `inset(${y}px ${x}px round 0px)`,
        },
      ],
      { duration: 240, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
    );
  }, [source]);

  function commit(next: ImageEdits) {
    if (next === edits) return;
    setHistory([...history.slice(0, historyIndex + 1), next]);
    setHistoryIndex(historyIndex + 1);
  }
  function changeHistory(index: number) {
    lastStyle.current = null;
    setHistoryIndex(index);
    setSelected(-1);
    setTextAnchor(null);
    setText("");
  }
  /** Restyles the selected mark; repeated changes of one property, like a slider drag, share an undo step. */
  function restyle(style: { color: string } | { strokeWidth: number }) {
    if (!edits || !styledMark) return;
    const next = styleImageMark(edits, selected, style);
    if (next === edits) return;
    const key = Object.keys(style)[0]!;
    const last = lastStyle.current;
    if (last?.edits === edits && last.mark === selected && last.key === key)
      setHistory([...history.slice(0, historyIndex), next]);
    else commit(next);
    lastStyle.current = { edits: next, mark: selected, key };
  }
  function chooseColor(value: string) {
    setColor(value);
    restyle({ color: value });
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
  function point(event: { clientX: number; clientY: number }, svg: SVGSVGElement): ImagePoint {
    const mapped = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      svg.getScreenCTM()!.inverse(),
    );
    return {
      x: Math.max(view!.x, Math.min(view!.x + view!.width, mapped.x)),
      y: Math.max(view!.y, Math.min(view!.y + view!.height, mapped.y)),
    };
  }
  function finishGesture(event: PointerEvent<SVGSVGElement>) {
    const active = gesture.current;
    if (!active || !touches.current?.up(event.pointerId, point(event, event.currentTarget))) return;
    let next = touches.current.edits(grid);
    if (active.tool === "crop") {
      const handle = touches.current.tap ? active.handle : undefined;
      const last = handleTap.current;
      if (handle && last?.handle === handle && event.timeStamp - last.time < doubleTapTime) {
        next = uncropImage(active.before, active.width, active.height);
        handleTap.current = null;
      } else handleTap.current = handle ? { handle, time: event.timeStamp } : null;
    }
    commit(next);
    if (active.tool === "box" || active.tool === "circle" || active.tool === "mosaic") {
      setSelected(next === active.before ? -1 : next.marks.length - 1);
      setTool("select");
    }
    gesture.current = null;
    touches.current = null;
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
        if (textAnchor) {
          setTextAnchor(null);
          setText("");
        } else requestLeave("close");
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
    textAnchor,
  ]);

  const bounds =
    source && displayed?.marks[selected]
      ? imageMarkBounds(displayed.marks[selected]!, source.width, source.height, textWidth)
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
            <header className="image-annotation-toolbar flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-7 sm:py-5">
              <IconTooltip
                label="Close"
                render={
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className="rounded-full"
                    aria-label="Close image editor"
                    onClick={() => requestLeave("close")}
                    disabled={saving}
                  />
                }
              >
                <XIcon />
              </IconTooltip>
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
                className="order-3 -m-1 max-w-full gap-1 overflow-x-auto p-1 sm:order-none sm:gap-2"
                size="lg"
              >
                {tools.map(({ value, label, icon: Icon }) => (
                  <IconTooltip
                    key={value}
                    label={label}
                    render={
                      <Toggle
                        value={value}
                        aria-label={label}
                        className="shrink-0 rounded-full"
                        disabled={value === "mosaic" && !grid}
                      />
                    }
                  >
                    <Icon />
                  </IconTooltip>
                ))}
              </ToggleGroup>
              <div className="flex items-center gap-2 sm:gap-3">
                <IconTooltip
                  label="Undo"
                  render={
                    <Button
                      variant="ghost"
                      size="icon-lg"
                      className="rounded-full"
                      aria-label="Undo"
                      onClick={() => changeHistory(historyIndex - 1)}
                      disabled={historyIndex === 0 || saving}
                    />
                  }
                >
                  <Undo2Icon />
                </IconTooltip>
                <IconTooltip
                  label="Redo"
                  render={
                    <Button
                      variant="ghost"
                      size="icon-lg"
                      className="rounded-full"
                      aria-label="Redo"
                      onClick={() => changeHistory(historyIndex + 1)}
                      disabled={historyIndex >= history.length - 1 || saving}
                    />
                  }
                >
                  <Redo2Icon />
                </IconTooltip>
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
              {source && edits && displayed && view ? (
                <svg
                  ref={svgRef}
                  role="img"
                  aria-label="Image editing canvas"
                  viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
                  width={view.width}
                  height={view.height}
                  className={`h-full w-full touch-none overflow-visible select-none ${tool === "select" || tool === "crop" ? "cursor-move" : tool === "text" ? "cursor-text" : "cursor-crosshair"}`}
                  onPointerDown={(event) => {
                    if (saving || event.button !== 0) return;
                    if (gesture.current) {
                      // A crop takes a second finger to pinch; the gesture ignores any other.
                      if (touches.current?.down(event.pointerId, point(event, event.currentTarget)))
                        event.currentTarget.setPointerCapture(event.pointerId);
                      return;
                    }
                    event.preventDefault();
                    const start = point(event, event.currentTarget);
                    if (tool === "text") {
                      if (textAnchor && text.trim()) {
                        placeText();
                        return;
                      }
                      const box = event.currentTarget.parentElement!.getBoundingClientRect();
                      setTextAnchor({
                        point: start,
                        left: event.clientX - box.left,
                        top: event.clientY - box.top,
                      });
                      return;
                    }
                    let hit = imageMarkAtPoint(
                      edits.marks,
                      start,
                      source.width,
                      source.height,
                      textWidth,
                      Math.max(6, source.width / 150),
                    );
                    const handle =
                      tool === "crop"
                        ? imageHandleAtPoint(edits.crop, start, handleSize * pixel)
                        : selectedMark && "region" in selectedMark
                          ? imageHandleAtPoint(selectedMark.region, start, handleSize * pixel)
                          : undefined;
                    if (tool === "select") {
                      const element =
                        event.target instanceof Element
                          ? event.target.closest("[data-mark-index]")
                          : null;
                      if (handle) hit = selected;
                      else if (element) hit = Number(element.getAttribute("data-mark-index"));
                      setSelected(hit);
                    } else setSelected(-1);
                    event.currentTarget.setPointerCapture(event.pointerId);
                    gesture.current = {
                      tool,
                      start,
                      points: [start],
                      before: edits,
                      color,
                      strokeWidth: Math.max(1, strokeUnit * thickness),
                      selected: hit,
                      width: source.width,
                      height: source.height,
                      handle,
                      textWidth,
                    };
                    touches.current = new ImageGestureTouches(
                      gesture.current,
                      event.pointerId,
                      (event.pointerType === "mouse" ? 0 : tapSlop) * pixel,
                    );
                    if (tool === "erase")
                      setPending(applyImageGesture(gesture.current, start, grid));
                  }}
                  onPointerMove={(event) => {
                    const active = gesture.current;
                    const svg = event.currentTarget;
                    if (!active || !touches.current?.move(event.pointerId, point(event, svg)))
                      return;
                    if (active.tool === "draw") {
                      const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
                      for (const sample of samples.length ? samples : [event])
                        active.points.push(point(sample, svg));
                    }
                    setPending(touches.current.edits(grid));
                  }}
                  onPointerUp={finishGesture}
                  onPointerCancel={(event) => {
                    // The browser took this pointer; the gesture is abandoned only if it followed it.
                    if (!touches.current?.has(event.pointerId)) return;
                    gesture.current = null;
                    touches.current = null;
                    setPending(null);
                  }}
                >
                  {/* The canvas box rarely matches the crop's aspect ratio, so hide what lies outside the crop. */}
                  <clipPath id={clipId}>
                    <rect {...view} />
                  </clipPath>
                  <g clipPath={`url(#${clipId})`}>
                    <image href={source.url} width={source.width} height={source.height} />
                    {displayed.marks.map((mark, index) => (
                      <MarkGroup
                        key={index}
                        mark={mark}
                        index={index}
                        width={source.width}
                        height={source.height}
                      />
                    ))}
                  </g>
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
                  {tool === "select" && bounds && "region" in displayed.marks[selected]! && (
                    <ResizeHandles region={bounds} size={handleSize * pixel} />
                  )}
                  {tool === "crop" && (
                    <>
                      <path
                        d={`M0 0H${source.width}V${source.height}H0Z M${displayed.crop.x} ${displayed.crop.y}h${displayed.crop.width}v${displayed.crop.height}h${-displayed.crop.width}Z`}
                        fillRule="evenodd"
                        fill="black"
                        fillOpacity={0.55}
                        className="cursor-default"
                      />
                      <rect
                        {...displayed.crop}
                        pointerEvents="none"
                        fill="none"
                        stroke="white"
                        strokeWidth={1.5 * pixel}
                      />
                      <ResizeHandles region={displayed.crop} size={handleSize * pixel} />
                    </>
                  )}
                </svg>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {error ? "Image unavailable" : "Opening image..."}
                </p>
              )}
              {source && textAnchor && (
                <input
                  key={`${textAnchor.left}:${textAnchor.top}`}
                  autoFocus
                  aria-label="Annotation text"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  disabled={saving}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      placeText();
                    }
                  }}
                  className="absolute border-0 bg-transparent p-0 font-semibold leading-none outline-none"
                  style={{
                    left: textAnchor.left,
                    top: textAnchor.top,
                    width: `${text.length + 1}ch`,
                    color,
                    fontFamily: imageTextFont.family,
                    fontSize: imageTextSize(source.width, source.height) / pixel,
                  }}
                />
              )}
              {imageCount > 1 && (
                <>
                  <IconTooltip
                    label="Previous image"
                    render={
                      <Button
                        variant="ghost"
                        size="icon-lg"
                        className="absolute left-1 rounded-full"
                        aria-label="Previous image"
                        onClick={() => requestLeave(-1)}
                        disabled={saving}
                      />
                    }
                  >
                    <ChevronLeftIcon />
                  </IconTooltip>
                  <IconTooltip
                    label="Next image"
                    render={
                      <Button
                        variant="ghost"
                        size="icon-lg"
                        className="absolute right-1 rounded-full"
                        aria-label="Next image"
                        onClick={() => requestLeave(1)}
                        disabled={saving}
                      />
                    }
                  >
                    <ChevronRightIcon />
                  </IconTooltip>
                </>
              )}
            </div>
            <footer className="flex shrink-0 flex-col items-center justify-center gap-3 px-5 pb-5 pt-2 sm:pb-7">
              {/* Hints and controls keep their space so the canvas does not shift between tools. */}
              <p className="h-4 text-xs text-muted-foreground">
                {tool === "text" && !textAnchor
                  ? "Click the image to add text"
                  : tool === "select" && selected >= 0
                    ? "Drag the selected mark to move it"
                    : tool === "erase"
                      ? "Drag over marks to remove them"
                      : tool === "crop"
                        ? "Drag or pinch to adjust. Double-click a handle to reset"
                        : ""}
              </p>
              <div
                className={`flex max-w-full items-center gap-3 overflow-x-auto px-2 py-2 ${showColors ? "" : "invisible"}`}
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
                    aria-pressed={shownColor === entry.value}
                    disabled={saving}
                    className="size-6 shrink-0 rounded-full border border-white/15 outline-offset-4 focus-visible:outline-2 aria-pressed:outline-2 aria-pressed:outline-white/70"
                    style={{ backgroundColor: entry.value }}
                    onClick={() => chooseColor(entry.value)}
                  />
                ))}
                <IconTooltip
                  label="Add custom color"
                  render={
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Add custom color"
                      className="shrink-0 rounded-full"
                      onClick={() => colorInput.current?.click()}
                      disabled={saving}
                    />
                  }
                >
                  <PlusIcon />
                </IconTooltip>
                <input
                  ref={colorInput}
                  type="color"
                  aria-label="Custom color"
                  className="sr-only"
                  value={shownColor}
                  onChange={(event) => {
                    const value = event.target.value;
                    chooseColor(value);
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
              <label
                className={`flex items-center gap-3 text-xs text-muted-foreground ${showThickness ? "" : "invisible"}`}
              >
                Thickness{" "}
                <input
                  type="range"
                  aria-label="Stroke thickness"
                  min={1}
                  max={24}
                  value={shownThickness}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    setThickness(value);
                    restyle({ strokeWidth: Math.max(1, strokeUnit * value) });
                  }}
                  className="w-40 accent-white"
                  disabled={saving}
                />
                <span className="w-5 tabular-nums">{shownThickness}</span>
              </label>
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
