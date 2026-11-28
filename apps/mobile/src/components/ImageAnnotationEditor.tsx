import { memo, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text as NativeText,
  TextInput,
  View,
  type GestureResponderEvent,
} from "react-native";
import { Image } from "expo-image";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { ClipPath, Defs, G, Path, Rect, SvgXml, Image as SvgImage } from "react-native-svg";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import {
  applyImageGesture,
  imageAnnotationColors,
  imageDrawPath,
  imageHandleAtPoint,
  imageHandlePoint,
  imageHandles,
  imageMarkAtPoint,
  imageMarkBounds,
  imageMarkStrokeWidth,
  imageMarkSvg,
  imageTextFont,
  imageTextSize,
  mosaicGridColors,
  mosaicGridSize,
  packImageHistory,
  styleImageMark,
  uncropImage,
  unpackImageHistory,
  ImageGestureTouches,
  type AnnotationTool,
  type ImageEdits,
  type ImageMark,
  type ImageGesture,
  type ImageHandle,
  type ImagePoint,
  type ImageRegion,
  type ImageTextWidth,
  type MosaicGrid,
} from "@t3tools/client-runtime/image-annotation";
import { PROVIDER_SEND_TURN_MAX_IMAGE_BYTES } from "@t3tools/contracts";
import type { DraftComposerImageAttachment } from "../lib/composerImages";
import { estimateBase64ByteSize } from "../lib/base64";
import { AppText as Text } from "./AppText";
import IconX from "@tabler/icons-react-native/IconX";
import IconArrowBackUp from "@tabler/icons-react-native/IconArrowBackUp";
import IconArrowForwardUp from "@tabler/icons-react-native/IconArrowForwardUp";
import IconCrop from "@tabler/icons-react-native/IconCrop";
import IconPencil from "@tabler/icons-react-native/IconPencil";
import IconTypography from "@tabler/icons-react-native/IconTypography";
import IconSquare from "@tabler/icons-react-native/IconSquare";
import IconCircle from "@tabler/icons-react-native/IconCircle";
import IconHandMove from "@tabler/icons-react-native/IconHandMove";
import IconEraser from "@tabler/icons-react-native/IconEraser";
import IconBlur from "@tabler/icons-react-native/IconBlur";
import IconChevronLeft from "@tabler/icons-react-native/IconChevronLeft";
import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import IconPlus from "@tabler/icons-react-native/IconPlus";

const tools = [
  { value: "select", label: "Move", icon: IconHandMove },
  { value: "crop", label: "Crop", icon: IconCrop },
  { value: "draw", label: "Draw", icon: IconPencil },
  { value: "text", label: "Text", icon: IconTypography },
  { value: "box", label: "Box", icon: IconSquare },
  { value: "circle", label: "Ellipse", icon: IconCircle },
  { value: "erase", label: "Eraser", icon: IconEraser },
  { value: "mosaic", label: "Mosaic", icon: IconBlur },
] as const;
const handleSize = 14;
const handlePadding = (handleSize * 9) / 16;
// How far from a handle, in screen points, a touch still grabs it.
const handleReach = 2 * handleSize;
// How far, in screen points, a touch can stray and still count as a tap.
const tapSlop = 6;
const doubleTapTime = 400;

function ResizeHandles({ region, size }: { region: ImageRegion; size: number }) {
  return imageHandles.map((handle) => {
    const at = imageHandlePoint(region, handle);
    return (
      <Rect
        key={handle}
        x={at.x - size / 2}
        y={at.y - size / 2}
        width={size}
        height={size}
        fill="#ffffff"
        stroke="#181a1a"
        strokeWidth={size / 8}
      />
    );
  });
}

/** One mark per SvgXml, so a gesture re-parses only the mark it changes. Freehand strokes and
 * mosaics skip the XML parse, which grows with the stroke or tile count and ran on every touch
 * sample. */
const MarkSvg = memo(function MarkSvg({
  mark,
  width,
  height,
}: {
  mark: ImageMark;
  width: number;
  height: number;
}) {
  if (mark.tool === "draw")
    return (
      <Path
        d={imageDrawPath(mark.points)}
        stroke={mark.color}
        strokeWidth={imageMarkStrokeWidth(mark, width, height)}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  if (mark.tool === "mosaic")
    return mark.cells.map((cell, index) => (
      <Rect
        key={index}
        x={cell.x}
        y={cell.y}
        width={cell.width}
        height={cell.height}
        fill={cell.color}
      />
    ));
  return (
    <SvgXml xml={`<svg>${imageMarkSvg(mark, width, height)}</svg>`} width={width} height={height} />
  );
});

function SelectionBounds({
  mark,
  width,
  height,
  textWidth,
  pixel,
}: {
  mark: ImageMark;
  width: number;
  height: number;
  textWidth: ImageTextWidth;
  pixel: number;
}) {
  const bounds = imageMarkBounds(mark, width, height, textWidth);
  return (
    <>
      <Rect
        {...bounds}
        fill="none"
        stroke="#ffffff"
        strokeWidth={2 * pixel}
        strokeDasharray={`${6 * pixel}`}
      />
      {"region" in mark && <ResizeHandles region={bounds} size={handleSize * pixel} />}
    </>
  );
}

/** The mark being drawn, moved or resized, and its selection frame when `selected`. It holds its own
 * state so a touch sample repaints only this overlay; while the editor re-rendered per sample, React
 * Native dropped the samples that arrived meanwhile. */
function LiveMark({
  ref,
  width,
  height,
  textWidth,
  pixel,
  selected,
}: {
  ref: Ref<(mark: ImageMark | null) => void>;
  width: number;
  height: number;
  textWidth: ImageTextWidth;
  pixel: number;
  selected: boolean;
}) {
  const [mark, setMark] = useState<ImageMark | null>(null);
  useImperativeHandle(ref, () => setMark, []);
  return (
    mark && (
      <>
        {/* Clipped like the canvas, since the overlay overhangs it. */}
        <G clipPath="url(#canvas)">
          <MarkSvg mark={mark} width={width} height={height} />
        </G>
        {selected && (
          <SelectionBounds
            mark={mark}
            width={width}
            height={height}
            textWidth={textWidth}
            pixel={pixel}
          />
        )}
      </>
    )
  );
}

const cropMask = "rgba(0, 0, 0, 0.55)";

function screenRegion(region: ImageRegion, pixel: number): ImageRegion {
  return {
    x: region.x / pixel,
    y: region.y / pixel,
    width: region.width / pixel,
    height: region.height / pixel,
  };
}

function CropHandle({
  rect,
  handle,
}: {
  rect: SharedValue<ImageRegion>;
  handle: (typeof imageHandles)[number];
}) {
  const at = imageHandlePoint({ x: 0, y: 0, width: 1, height: 1 }, handle);
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: rect.value.x + at.x * rect.value.width - handleSize / 2 },
      { translateY: rect.value.y + at.y * rect.value.height - handleSize / 2 },
    ],
  }));
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          width: handleSize,
          height: handleSize,
          backgroundColor: "#ffffff",
          borderColor: "#181a1a",
          borderWidth: handleSize / 8,
        },
        style,
      ]}
    />
  );
}

/** The crop mask, frame and handles, in screen points over the canvas. A drag writes the shared
 * value, so neither React nor the SVG canvas redraws on each touch sample. */
function LiveCrop({
  ref,
  crop,
  pixel,
}: {
  ref: Ref<(crop: ImageRegion) => void>;
  crop: ImageRegion;
  pixel: number;
}) {
  const rect = useSharedValue(screenRegion(crop, pixel));
  useImperativeHandle(
    ref,
    () => (region) => {
      rect.value = screenRegion(region, pixel);
    },
    [rect, pixel],
  );
  useEffect(() => {
    rect.value = screenRegion(crop, pixel);
  }, [rect, crop, pixel]);
  const top = useAnimatedStyle(() => ({ height: rect.value.y }));
  const bottom = useAnimatedStyle(() => ({ top: rect.value.y + rect.value.height }));
  const left = useAnimatedStyle(() => ({
    top: rect.value.y,
    height: rect.value.height,
    width: rect.value.x,
  }));
  const right = useAnimatedStyle(() => ({
    top: rect.value.y,
    height: rect.value.height,
    left: rect.value.x + rect.value.width,
  }));
  // Centered on the crop edge, like the SVG stroke it replaced.
  const frame = useAnimatedStyle(() => ({
    left: rect.value.x - 1,
    top: rect.value.y - 1,
    width: rect.value.width + 2,
    height: rect.value.height + 2,
  }));
  return (
    <View pointerEvents="none" style={{ position: "absolute", inset: 0 }}>
      <Animated.View
        style={[
          { position: "absolute", left: 0, right: 0, top: 0, backgroundColor: cropMask },
          top,
        ]}
      />
      <Animated.View
        style={[
          { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: cropMask },
          bottom,
        ]}
      />
      <Animated.View style={[{ position: "absolute", left: 0, backgroundColor: cropMask }, left]} />
      <Animated.View
        style={[{ position: "absolute", right: 0, backgroundColor: cropMask }, right]}
      />
      <Animated.View
        style={[{ position: "absolute", borderWidth: 2, borderColor: "#ffffff" }, frame]}
      />
      {imageHandles.map((handle) => (
        <CropHandle key={handle} rect={rect} handle={handle} />
      ))}
    </View>
  );
}

function MosaicSampler({
  source,
  width,
  height,
  onReady,
  onError,
}: {
  source: string;
  width: number;
  height: number;
  onReady: (grid: MosaicGrid) => void;
  onError: () => void;
}) {
  const { columns, rows } = mosaicGridSize(width, height);
  // The source is a data URL several megabytes long; build the page once, not on every editor render.
  const page = useMemo(
    () => ({
      html: `<!doctype html><script>
    const image = new Image();
    image.onload = () => {
      try {
      const canvas = document.createElement('canvas');
      canvas.width = ${columns}; canvas.height = ${rows};
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      window.ReactNativeWebView.postMessage(JSON.stringify(Array.from(context.getImageData(0, 0, canvas.width, canvas.height).data)));
      } catch { window.ReactNativeWebView.postMessage('error'); }
    };
    image.onerror = () => window.ReactNativeWebView.postMessage('error');
    image.src = ${JSON.stringify(source).replace(/</g, "\\u003c")};
  </script>`,
    }),
    [source, columns, rows],
  );
  return (
    <View
      style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <WebView
        source={page}
        originWhitelist={["about:blank"]}
        scrollEnabled={false}
        onMessage={(event) => {
          try {
            const pixels: unknown = JSON.parse(event.nativeEvent.data);
            if (
              !Array.isArray(pixels) ||
              pixels.length !== columns * rows * 4 ||
              !pixels.every((value) => typeof value === "number")
            ) {
              onError();
              return;
            }
            onReady({ columns, rows, colors: mosaicGridColors(pixels) });
          } catch {
            onError();
          }
        }}
        onError={onError}
      />
    </View>
  );
}

export function ImageAnnotationEditor({
  image,
  imageIndex,
  imageCount,
  onSave,
  onClose,
  onNavigate,
}: {
  image: DraftComposerImageAttachment;
  imageIndex: number;
  imageCount: number;
  onSave: (image: DraftComposerImageAttachment, direction?: -1 | 1) => void;
  onClose: () => void;
  onNavigate: (direction: -1 | 1) => void;
}) {
  const source = image.annotationDocument?.sourceDataUrl ?? image.dataUrl;
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [layout, setLayout] = useState({ width: 1, height: 1 });
  const [history, setHistory] = useState<ImageEdits[]>([]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [tool, setTool] = useState<AnnotationTool>("select");
  const [color, setColor] = useState("#ef4444");
  const [customColors, setCustomColors] = useState<ReadonlyArray<string>>([]);
  const [customColor, setCustomColor] = useState<string | null>(null);
  const [thickness, setThickness] = useState(4);
  const [sliderWidth, setSliderWidth] = useState(1);
  const [text, setText] = useState("");
  const [textAnchor, setTextAnchor] = useState<ImagePoint | null>(null);
  const [pending, setPending] = useState<ImageEdits | null>(null);
  const [gestureActive, setGestureActive] = useState(false);
  const [selected, setSelected] = useState(-1);
  // The selected mark while a drag moves it. The canvas hides it and the live overlay draws it, so
  // the canvas with the photo redraws once per drag instead of once per touch sample.
  const [live, setLive] = useState(-1);
  // Text widths at this image's text size, keyed by text.
  const [textWidths, setTextWidths] = useState<ReadonlyMap<string, number>>(new Map());
  const [grid, setGrid] = useState<MosaicGrid | null>(null);
  const [mosaicFailed, setMosaicFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const svg = useRef<Svg | null>(null);
  const gesture = useRef<ImageGesture | null>(null);
  const touches = useRef<ImageGestureTouches | null>(null);
  // The last tap on a crop handle, which a second tap on it soon after turns into a crop reset.
  const handleTap = useRef<{ handle: ImageHandle; time: number } | null>(null);
  const liveMark = useRef<(mark: ImageMark | null) => void>(null);
  const liveCrop = useRef<(crop: ImageRegion) => void>(null);
  // Canvas origin in page coordinates, taken when a touch starts on the canvas.
  const origin = useRef({ x: 0, y: 0 });
  const savedEdits = useRef<ImageEdits | null>(null);
  const confirming = useRef(false);
  const lastStyle = useRef<{ edits: ImageEdits; mark: number; key: string } | null>(null);
  const edits = history[historyIndex];
  const draftText =
    textAnchor && text.trim()
      ? { tool: "text" as const, color, text: text.trim(), point: textAnchor }
      : null;
  const displayed = pending ?? edits;
  const textWidth: ImageTextWidth = (value) => textWidths.get(value) ?? 0;
  const unmeasured = new Set(
    [...(edits?.marks ?? []), ...(draftText ? [draftText] : [])].flatMap((mark) =>
      mark.tool === "text" && !textWidths.has(mark.text) ? [mark.text] : [],
    ),
  );
  const boundsMark = live < 0 ? displayed?.marks[selected] : undefined;
  const view =
    size && tool === "crop" ? { x: 0, y: 0, width: size.width, height: size.height } : edits?.crop;
  const canvasSize = view
    ? {
        width: Math.min(layout.width, (layout.height * view.width) / view.height),
        height: Math.min(layout.height, (layout.width * view.height) / view.width),
      }
    : layout;
  // Image units per screen point, so handles and text keep their on-screen size.
  const pixel = view ? view.width / canvasSize.width : 1;
  // Overhangs the canvas by half a handle so edge handles are not clipped.
  const overlay = view && {
    style: { position: "absolute", left: -handlePadding, top: -handlePadding } as const,
    width: canvasSize.width + 2 * handlePadding,
    height: canvasSize.height + 2 * handlePadding,
    viewBox: `${view.x - handlePadding * pixel} ${view.y - handlePadding * pixel} ${view.width + 2 * handlePadding * pixel} ${view.height + 2 * handlePadding * pixel}`,
  };
  const selectedMark = tool === "select" ? edits?.marks[selected] : undefined;
  const styledMark = selectedMark?.tool === "mosaic" ? undefined : selectedMark;
  const strokedMark = styledMark?.tool === "text" ? undefined : styledMark;
  const shownColor = styledMark?.color ?? color;
  const shownThickness =
    strokedMark && size
      ? Math.max(
          1,
          Math.min(
            24,
            Math.round(imageMarkStrokeWidth(strokedMark, size.width, size.height) / pixel),
          ),
        )
      : thickness;
  const showColors = ["box", "circle", "draw", "text"].includes(tool) || !!styledMark;
  const showThickness = ["box", "circle", "draw", "erase"].includes(tool) || !!strokedMark;

  useEffect(() => {
    let cancelled = false;
    Image.loadAsync(source)
      .then(({ width, height }) => {
        if (cancelled) return;
        const document = image.annotationDocument;
        const restored = document ? unpackImageHistory(document) : [];
        const initial = restored.length
          ? restored
          : [{ crop: { x: 0, y: 0, width, height }, marks: [] }];
        const index = Math.max(0, Math.min(document?.index ?? 0, initial.length - 1));
        setSize({ width, height });
        setHistory(initial);
        setHistoryIndex(index);
        setCustomColors(document?.customColors ?? []);
        savedEdits.current = initial[index]!;
      })
      .catch(() => {
        if (!cancelled) setError("Could not open this image for editing.");
      });
    return () => {
      cancelled = true;
    };
  }, [source, image.annotationDocument]);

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
  function chooseThickness(value: number) {
    setThickness(value);
    restyle({ strokeWidth: value * pixel });
  }
  function placeText() {
    if (edits && draftText) {
      commit({ ...edits, marks: [...edits.marks, draftText] });
      setSelected(edits.marks.length);
      setTool("select");
    }
    setTextAnchor(null);
    setText("");
  }
  /** Maps a touch to image units. Uses page coordinates because `locationX` is relative to
   * whichever view is under the finger on Android, which jumps once the finger leaves the canvas. */
  function point(touch: { pageX: number; pageY: number }): ImagePoint {
    const area = view!;
    const x = touch.pageX - origin.current.x;
    const y = touch.pageY - origin.current.y;
    return {
      x: Math.max(
        area.x,
        Math.min(area.x + area.width, area.x + (x / canvasSize.width) * area.width),
      ),
      y: Math.max(
        area.y,
        Math.min(area.y + area.height, area.y + (y / canvasSize.height) * area.height),
      ),
    };
  }
  function finish(interrupted = false) {
    const active = gesture.current;
    if (!active || !touches.current) return;
    let next = touches.current.edits(grid);
    if (interrupted) handleTap.current = null;
    if (active.tool === "crop" && !interrupted) {
      const handle = touches.current.tap ? active.handle : undefined;
      const last = handleTap.current;
      const time = Date.now();
      if (handle && last?.handle === handle && time - last.time < doubleTapTime) {
        next = uncropImage(active.before, active.width, active.height);
        handleTap.current = null;
      } else handleTap.current = handle ? { handle, time } : null;
    }
    liveCrop.current?.(next.crop);
    commit(next);
    if (["box", "circle", "mosaic"].includes(active.tool) && next !== edits) {
      setTool("select");
      setSelected(next.marks.length - 1);
    }
    gesture.current = null;
    setGestureActive(false);
    touches.current = null;
    liveMark.current?.(null);
    setLive(-1);
    setPending(null);
  }
  /** Passes the touches an event changed to the gesture. Returns whether one of them joined, moved,
   * or ended it, per `apply`. */
  function track(event: GestureResponderEvent, apply: "down" | "move" | "up") {
    let followed = false;
    for (const touch of event.nativeEvent.changedTouches) {
      const at = point(touch);
      if (apply === "down") {
        // A finger off the canvas, on the toolbar say, cannot pinch it.
        const x = touch.pageX - origin.current.x;
        const y = touch.pageY - origin.current.y;
        if (
          x < -handleReach ||
          y < -handleReach ||
          x > canvasSize.width + handleReach ||
          y > canvasSize.height + handleReach
        )
          continue;
      }
      followed = touches.current?.[apply](touch.identifier, at) || followed;
    }
    return followed;
  }
  function leave(direction?: -1 | 1) {
    if (direction === undefined) onClose();
    else onNavigate(direction);
  }
  function requestLeave(direction?: -1 | 1) {
    if (saving || confirming.current) return;
    if (edits === savedEdits.current && !text.trim()) {
      leave(direction);
      return;
    }
    confirming.current = true;
    Alert.alert(
      "Save image changes?",
      "Your changes will be lost if you discard them.",
      [
        {
          text: "Keep editing",
          style: "cancel",
          onPress: () => {
            confirming.current = false;
          },
        },
        {
          text: "Discard",
          style: "destructive",
          onPress: () => {
            confirming.current = false;
            leave(direction);
          },
        },
        {
          text: "Save",
          onPress: () => {
            confirming.current = false;
            save(direction);
          },
        },
      ],
      {
        cancelable: true,
        onDismiss: () => {
          confirming.current = false;
        },
      },
    );
  }
  function save(direction?: -1 | 1) {
    if (!edits || !size || !svg.current || saving || gesture.current) return;
    if (edits === savedEdits.current && !draftText) {
      leave(direction);
      return;
    }
    const nextHistory = draftText
      ? [...history.slice(0, historyIndex + 1), { ...edits, marks: [...edits.marks, draftText] }]
      : history;
    const nextIndex = draftText ? historyIndex + 1 : historyIndex;
    setSaving(true);
    setError(null);
    setSelected(-1);
    try {
      svg.current.toDataURL(
        (base64) => {
          const sizeBytes = estimateBase64ByteSize(base64);
          if (sizeBytes <= 0 || sizeBytes > PROVIDER_SEND_TURN_MAX_IMAGE_BYTES) {
            setError("The edited image is too large to attach. Try cropping it.");
            setSaving(false);
            return;
          }
          const dataUrl = `data:image/png;base64,${base64}`;
          onSave(
            {
              type: "image",
              id: image.id,
              name: `${image.name.replace(/(?:-edited)?\.[^.]+$/, "")}-edited.png`,
              mimeType: "image/png",
              sizeBytes,
              dataUrl,
              previewUri: dataUrl,
              annotationDocument: packImageHistory(
                source,
                size.width,
                size.height,
                nextHistory,
                nextIndex,
                customColors,
              ),
            },
            direction,
          );
          setSaving(false);
        },
        { width: edits.crop.width, height: edits.crop.height },
      );
    } catch {
      setError("Could not save the edited image.");
      setSaving(false);
    }
  }
  function slider(event: GestureResponderEvent) {
    chooseThickness(
      Math.max(1, Math.min(24, Math.round(1 + (event.nativeEvent.locationX / sliderWidth) * 23))),
    );
  }

  return (
    <Modal visible animationType="fade" onRequestClose={() => requestLeave()}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: "#181a1a" }}>
          {size && !grid && !mosaicFailed && (
            <MosaicSampler
              source={source}
              width={size.width}
              height={size.height}
              onReady={setGrid}
              onError={() => {
                setMosaicFailed(true);
                setError("Mosaic is unavailable for this image.");
              }}
            />
          )}
          {/* react-native-svg resolves text fonts like RN Text, so laying the text out here measures
          the glyphs the canvas draws. Wide enough that no text wraps. */}
          {size && unmeasured.size > 0 && (
            <View
              style={{ position: "absolute", width: 100_000, height: 0, overflow: "hidden" }}
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              {[...unmeasured].map((value) => (
                <NativeText
                  key={value}
                  allowFontScaling={false}
                  style={{
                    position: "absolute",
                    fontFamily: imageTextFont.family,
                    fontWeight: imageTextFont.weight,
                    fontSize: imageTextSize(size.width, size.height),
                  }}
                  onLayout={(event) => {
                    const { width } = event.nativeEvent.layout;
                    setTextWidths((widths) => new Map(widths).set(value, width));
                  }}
                >
                  {value}
                </NativeText>
              ))}
            </View>
          )}
          <View className="flex-row items-center justify-between px-4 py-2">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel image editing"
              onPress={() => requestLeave()}
              disabled={saving}
              className="size-11 items-center justify-center rounded-full"
            >
              <IconX size={24} color="#c3c7c7" />
            </Pressable>
            <View className="flex-row items-center gap-2">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Undo"
                onPress={() => changeHistory(historyIndex - 1)}
                disabled={historyIndex === 0 || saving}
                className="size-11 items-center justify-center"
                style={{ opacity: historyIndex === 0 ? 0.3 : 1 }}
              >
                <IconArrowBackUp size={24} color="#c3c7c7" />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Redo"
                onPress={() => changeHistory(historyIndex + 1)}
                disabled={historyIndex >= history.length - 1 || saving}
                className="size-11 items-center justify-center"
                style={{ opacity: historyIndex >= history.length - 1 ? 0.3 : 1 }}
              >
                <IconArrowForwardUp size={24} color="#c3c7c7" />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save image"
                onPress={() => save()}
                disabled={!edits || saving}
                className="h-11 items-center justify-center rounded-full px-6"
                style={{ backgroundColor: "#eeeeee" }}
              >
                <Text style={{ color: "#181a1a" }} className="font-t3-bold">
                  {saving ? "Saving..." : "Save"}
                </Text>
              </Pressable>
            </View>
          </View>
          <ScrollView
            scrollEnabled={!gestureActive}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ paddingHorizontal: 16, gap: 10, paddingVertical: 8 }}
          >
            {tools.map(({ value, label, icon: Icon }) => (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ selected: tool === value }}
                onPress={() => {
                  placeText();
                  setTool(value);
                  setSelected(-1);
                }}
                disabled={saving || (value === "mosaic" && !grid)}
                className="items-center gap-1"
                style={{ opacity: value === "mosaic" && !grid ? 0.3 : 1 }}
              >
                <View
                  className="size-11 items-center justify-center rounded-full"
                  style={{ backgroundColor: tool === value ? "#eeeeee" : "#303333" }}
                >
                  <Icon size={23} color={tool === value ? "#181a1a" : "#c3c7c7"} />
                </View>
                <Text style={{ color: "#c3c7c7" }} className="text-xs">
                  {label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          <View
            className="min-h-0 flex-1 items-center justify-center p-3"
            onLayout={(event) =>
              setLayout({
                width: event.nativeEvent.layout.width - 24,
                height: event.nativeEvent.layout.height - 24,
              })
            }
          >
            {size && edits && displayed && view ? (
              <View
                style={canvasSize}
                // Lets edge handles be grabbed from just outside the image, up to this view's padding.
                hitSlop={handleReach}
                onStartShouldSetResponder={() => !saving}
                // A second finger on a button or the slider asks for the touch; keep it so the
                // gesture is not cancelled and the button does not fire.
                onResponderTerminationRequest={() => !gesture.current}
                onResponderGrant={(event) => {
                  const { pageX, pageY, locationX, locationY, identifier } = event.nativeEvent;
                  origin.current = { x: pageX - locationX, y: pageY - locationY };
                  const start = point(event.nativeEvent);
                  if (tool === "text") {
                    if (draftText) placeText();
                    else setTextAnchor(start);
                    return;
                  }
                  const handle =
                    tool === "crop"
                      ? imageHandleAtPoint(edits.crop, start, handleReach * pixel)
                      : selectedMark && "region" in selectedMark
                        ? imageHandleAtPoint(selectedMark.region, start, handleReach * pixel)
                        : undefined;
                  const target = handle
                    ? selected
                    : tool === "select"
                      ? imageMarkAtPoint(
                          edits.marks,
                          start,
                          size.width,
                          size.height,
                          textWidth,
                          8 * pixel,
                        )
                      : -1;
                  setSelected(target);
                  gesture.current = {
                    tool,
                    before: edits,
                    start,
                    points: [start],
                    color,
                    strokeWidth: thickness * pixel,
                    selected: target,
                    width: size.width,
                    height: size.height,
                    handle,
                    textWidth,
                  };
                  touches.current = new ImageGestureTouches(
                    gesture.current,
                    identifier,
                    tapSlop * pixel,
                  );
                  setGestureActive(true);
                  if (tool === "erase") setPending(applyImageGesture(gesture.current, start, grid));
                  if (tool === "draw")
                    liveMark.current?.({
                      tool,
                      color,
                      strokeWidth: thickness * pixel,
                      points: [start],
                    });
                }}
                onResponderStart={(event) => track(event, "down")}
                onResponderMove={(event) => {
                  const active = gesture.current;
                  if (!active || !touches.current || !track(event, "move")) return;
                  const end = touches.current.point;
                  if (active.tool === "draw") {
                    active.points.push(end);
                    liveMark.current?.({
                      tool: "draw",
                      color: active.color,
                      strokeWidth: active.strokeWidth,
                      points: [...active.points],
                    });
                    return;
                  }
                  if (active.tool === "crop") {
                    liveCrop.current?.(touches.current.edits(grid).crop);
                    return;
                  }
                  const next = applyImageGesture(active, end, grid);
                  if (active.tool === "erase") {
                    setPending(next);
                    return;
                  }
                  const index =
                    active.tool === "select" ? active.selected : active.before.marks.length;
                  if (active.tool === "select" && next !== active.before && live !== index)
                    setLive(index);
                  liveMark.current?.(next.marks[index] ?? null);
                }}
                onResponderEnd={(event) => {
                  if (track(event, "up")) finish();
                }}
                // Fires once no finger is left on the canvas, after the gesture has usually finished.
                onResponderRelease={() => finish()}
                // Preserve the latest edits if a native view or the system takes the touch.
                onResponderTerminate={() => finish(true)}
              >
                <Svg
                  ref={svg}
                  width="100%"
                  height="100%"
                  viewBox={`${edits.crop.x} ${edits.crop.y} ${edits.crop.width} ${edits.crop.height}`}
                >
                  <SvgImage href={source} width={size.width} height={size.height} />
                  {displayed.marks.map((mark, index) =>
                    index === live ? null : (
                      <MarkSvg key={index} mark={mark} width={size.width} height={size.height} />
                    ),
                  )}
                  {draftText && (
                    <MarkSvg mark={draftText} width={size.width} height={size.height} />
                  )}
                </Svg>
                {tool === "crop" && (
                  // Covers the exported canvas, which keeps the saved crop as its viewBox. Kept apart
                  // from the crop frame so dragging the frame does not redraw the photo.
                  <Svg pointerEvents="none" {...overlay}>
                    <SvgImage href={source} width={size.width} height={size.height} />
                    {edits.marks.map((mark, index) => (
                      <MarkSvg key={index} mark={mark} width={size.width} height={size.height} />
                    ))}
                  </Svg>
                )}
                {tool === "crop" && <LiveCrop ref={liveCrop} crop={edits.crop} pixel={pixel} />}
                {tool !== "crop" && (
                  <Svg pointerEvents="none" {...overlay}>
                    <Defs>
                      <ClipPath id="canvas">
                        <Rect {...view} />
                      </ClipPath>
                    </Defs>
                    <LiveMark
                      ref={liveMark}
                      width={size.width}
                      height={size.height}
                      textWidth={textWidth}
                      pixel={pixel}
                      selected={live >= 0}
                    />
                    {boundsMark && (
                      <SelectionBounds
                        mark={boundsMark}
                        width={size.width}
                        height={size.height}
                        textWidth={textWidth}
                        pixel={pixel}
                      />
                    )}
                  </Svg>
                )}
                {textAnchor && (
                  <TextInput
                    autoFocus
                    accessibilityLabel="Annotation text"
                    value={text}
                    onChangeText={setText}
                    onSubmitEditing={placeText}
                    editable={!saving}
                    returnKeyType="done"
                    style={{
                      position: "absolute",
                      left: (textAnchor.x - view.x) / pixel,
                      top: (textAnchor.y - view.y) / pixel,
                      minWidth: 24,
                      padding: 0,
                      color,
                      fontSize: imageTextSize(size.width, size.height) / pixel,
                      fontWeight: "600",
                    }}
                  />
                )}
              </View>
            ) : (
              <Text style={{ color: "#c3c7c7" }}>
                {error ? "Image unavailable" : "Opening image..."}
              </Text>
            )}
          </View>
          {imageCount > 1 && (
            <View className="flex-row items-center justify-center gap-6">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Previous image"
                onPress={() => requestLeave(-1)}
                disabled={saving}
                className="size-11 items-center justify-center"
              >
                <IconChevronLeft size={24} color="#c3c7c7" />
              </Pressable>
              <Text style={{ color: "#c3c7c7" }}>
                {imageIndex + 1} / {imageCount}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Next image"
                onPress={() => requestLeave(1)}
                disabled={saving}
                className="size-11 items-center justify-center"
              >
                <IconChevronRight size={24} color="#c3c7c7" />
              </Pressable>
            </View>
          )}
          <View className="items-center gap-3 px-4 pb-4 pt-2">
            {/* Hints and controls keep their space so the canvas does not shift between tools. */}
            <View
              style={{ maxWidth: "100%", opacity: showColors ? 1 : 0 }}
              pointerEvents={showColors ? "auto" : "none"}
              accessibilityElementsHidden={!showColors}
              importantForAccessibility={showColors ? "auto" : "no-hide-descendants"}
            >
              <ScrollView
                scrollEnabled={!gestureActive}
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flexGrow: 0, maxWidth: "100%" }}
                contentContainerStyle={{ alignItems: "center", gap: 14, padding: 7 }}
              >
                {[
                  ...imageAnnotationColors,
                  ...customColors.map((value) => ({ name: value, value })),
                ].map((entry) => (
                  <Pressable
                    key={entry.value}
                    accessibilityRole="button"
                    accessibilityLabel={entry.name}
                    accessibilityState={{ selected: shownColor === entry.value }}
                    onPress={() => chooseColor(entry.value)}
                    disabled={saving}
                    hitSlop={5}
                    className="size-7 rounded-full border-2"
                    style={{
                      backgroundColor: entry.value,
                      borderColor: shownColor === entry.value ? "#eeeeee" : "#555858",
                    }}
                  />
                ))}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Add custom color"
                  onPress={() => setCustomColor(shownColor)}
                  disabled={saving}
                  className="size-9 items-center justify-center rounded-full"
                  style={{ backgroundColor: "#303333" }}
                >
                  <IconPlus size={22} color="#c3c7c7" />
                </Pressable>
              </ScrollView>
            </View>
            {customColor !== null && (
              <View className="flex-row items-center gap-3">
                <TextInput
                  accessibilityLabel="Custom hex color"
                  value={customColor}
                  onChangeText={setCustomColor}
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={7}
                  style={{ color: "#eeeeee", backgroundColor: "#303333", width: 130 }}
                  className="rounded-xl p-3"
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Use custom color"
                  disabled={!/^#[0-9a-f]{6}$/i.test(customColor)}
                  onPress={() => {
                    const value = customColor.toLowerCase();
                    chooseColor(value);
                    if (
                      ![
                        ...imageAnnotationColors.map((entry) => entry.value),
                        ...customColors,
                      ].includes(value)
                    )
                      setCustomColors([...customColors, value]);
                    setCustomColor(null);
                  }}
                  className="p-3"
                >
                  <Text
                    style={{ color: /^#[0-9a-f]{6}$/i.test(customColor) ? "#eeeeee" : "#666666" }}
                  >
                    Add
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Cancel custom color"
                  onPress={() => setCustomColor(null)}
                  className="p-3"
                >
                  <IconX size={20} color="#c3c7c7" />
                </Pressable>
              </View>
            )}
            <View
              className="w-full flex-row items-center gap-4 px-4"
              style={{ opacity: showThickness ? 1 : 0 }}
              pointerEvents={showThickness ? "auto" : "none"}
              accessibilityElementsHidden={!showThickness}
              importantForAccessibility={showThickness ? "auto" : "no-hide-descendants"}
            >
              <View
                pointerEvents="none"
                style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: "#c3c7c7" }}
              />
              <View
                accessibilityRole="adjustable"
                accessibilityLabel="Stroke thickness"
                accessibilityValue={{ min: 1, max: 24, now: shownThickness }}
                accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
                onAccessibilityAction={(event) =>
                  chooseThickness(
                    Math.max(
                      1,
                      Math.min(
                        24,
                        shownThickness + (event.nativeEvent.actionName === "increment" ? 1 : -1),
                      ),
                    ),
                  )
                }
                style={{ flex: 1, height: 44, justifyContent: "center" }}
                onLayout={(event) => setSliderWidth(event.nativeEvent.layout.width)}
                onStartShouldSetResponder={() => true}
                onMoveShouldSetResponder={() => true}
                onResponderGrant={slider}
                onResponderMove={slider}
              >
                <View
                  pointerEvents="none"
                  style={{ height: 4, backgroundColor: "#555858", borderRadius: 2 }}
                />
                <View
                  pointerEvents="none"
                  style={{
                    position: "absolute",
                    left: `${((shownThickness - 1) / 23) * 100}%`,
                    marginLeft: -10,
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                    backgroundColor: "#eeeeee",
                  }}
                />
              </View>
              <View
                pointerEvents="none"
                style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: "#c3c7c7" }}
              />
            </View>
            <Text style={{ color: "#a0a4a4", minHeight: 16 }} className="text-xs">
              {tool === "select"
                ? "Drag text or shapes to move them"
                : tool === "crop"
                  ? "Drag or pinch to adjust. Double-tap a handle to reset"
                  : tool === "text"
                    ? "Tap the image to add text"
                    : tool === "erase"
                      ? "Drag over annotations to erase them"
                      : tool === "mosaic"
                        ? "Drag over the area to pixelate"
                        : ""}
            </Text>
            {error && (
              <Text
                accessibilityLiveRegion="polite"
                style={{ color: "#eeeeee" }}
                className="text-sm"
              >
                {error}
              </Text>
            )}
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
