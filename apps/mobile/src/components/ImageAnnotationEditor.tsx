import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
  type GestureResponderEvent,
} from "react-native";
import Svg, { Path, Rect, SvgXml, Image as SvgImage } from "react-native-svg";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import {
  applyImageGesture,
  imageAnnotationColors,
  imageHandleAtPoint,
  imageHandlePoint,
  imageHandles,
  imageMarkAtPoint,
  imageMarkBounds,
  imageMarkStrokeWidth,
  imageMarkSvg,
  imageTextSize,
  mosaicGridColors,
  mosaicGridSize,
  packImageHistory,
  styleImageMark,
  unpackImageHistory,
  type AnnotationTool,
  type ImageEdits,
  type ImageGesture,
  type ImagePoint,
  type ImageRegion,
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
  const html = `<!doctype html><script>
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
  </script>`;
  return (
    <View
      style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <WebView
        source={{ html }}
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
  const [selected, setSelected] = useState(-1);
  const [grid, setGrid] = useState<MosaicGrid | null>(null);
  const [mosaicFailed, setMosaicFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const svg = useRef<Svg | null>(null);
  const gesture = useRef<ImageGesture | null>(null);
  const savedEdits = useRef<ImageEdits | null>(null);
  const confirming = useRef(false);
  const lastStyle = useRef<{ edits: ImageEdits; mark: number; key: string } | null>(null);
  const edits = history[historyIndex];
  const draftText =
    textAnchor && text.trim()
      ? { tool: "text" as const, color, text: text.trim(), point: textAnchor }
      : null;
  const displayed = pending ?? edits;
  const marksXml =
    size && displayed
      ? `<svg>${displayed.marks.map((mark) => imageMarkSvg(mark, size.width, size.height)).join("")}</svg>`
      : "";
  const bounds =
    size && displayed?.marks[selected]
      ? imageMarkBounds(displayed.marks[selected]!, size.width, size.height)
      : null;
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
    Image.getSize(source)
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
  function point(event: GestureResponderEvent): ImagePoint {
    const area = view!;
    return {
      x: Math.max(
        area.x,
        Math.min(
          area.x + area.width,
          area.x + (event.nativeEvent.locationX / canvasSize.width) * area.width,
        ),
      ),
      y: Math.max(
        area.y,
        Math.min(
          area.y + area.height,
          area.y + (event.nativeEvent.locationY / canvasSize.height) * area.height,
        ),
      ),
    };
  }
  function finish(event: GestureResponderEvent) {
    const active = gesture.current;
    if (!active) return;
    const next = applyImageGesture(active, point(event), grid);
    commit(next);
    if (["box", "circle", "mosaic"].includes(active.tool) && next !== edits) {
      setTool("select");
      setSelected(next.marks.length - 1);
    }
    gesture.current = null;
    setPending(null);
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
                onStartShouldSetResponder={() => !saving}
                onResponderGrant={(event) => {
                  const start = point(event);
                  if (tool === "text") {
                    if (draftText) placeText();
                    else setTextAnchor(start);
                    return;
                  }
                  const handle =
                    tool === "crop"
                      ? imageHandleAtPoint(edits.crop, start, 2 * handleSize * pixel)
                      : selectedMark && "region" in selectedMark
                        ? imageHandleAtPoint(selectedMark.region, start, 2 * handleSize * pixel)
                        : undefined;
                  const target = handle
                    ? selected
                    : tool === "select"
                      ? imageMarkAtPoint(edits.marks, start, size.width, size.height, 8 * pixel)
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
                  };
                  if (tool === "erase") setPending(applyImageGesture(gesture.current, start, grid));
                }}
                onResponderMove={(event) => {
                  const active = gesture.current;
                  if (!active) return;
                  const end = point(event);
                  if (active.tool === "draw") active.points.push(end);
                  setPending(applyImageGesture(active, end, grid));
                }}
                onResponderRelease={finish}
                onResponderTerminate={() => {
                  gesture.current = null;
                  setPending(null);
                }}
              >
                <Svg
                  ref={svg}
                  width="100%"
                  height="100%"
                  viewBox={`${edits.crop.x} ${edits.crop.y} ${edits.crop.width} ${edits.crop.height}`}
                >
                  <SvgImage href={source} width={size.width} height={size.height} />
                  <SvgXml xml={marksXml} width={size.width} height={size.height} />
                  {draftText && (
                    <SvgXml
                      xml={`<svg>${imageMarkSvg(draftText, size.width, size.height)}</svg>`}
                      width={size.width}
                      height={size.height}
                    />
                  )}
                </Svg>
                {(bounds || tool === "crop") && (
                  // Overhangs the canvas by half a handle so edge handles are not clipped.
                  <Svg
                    pointerEvents="none"
                    style={{ position: "absolute", left: -handlePadding, top: -handlePadding }}
                    width={canvasSize.width + 2 * handlePadding}
                    height={canvasSize.height + 2 * handlePadding}
                    viewBox={`${view.x - handlePadding * pixel} ${view.y - handlePadding * pixel} ${view.width + 2 * handlePadding * pixel} ${view.height + 2 * handlePadding * pixel}`}
                  >
                    {tool === "crop" ? (
                      // Covers the exported canvas, which keeps the saved crop as its viewBox.
                      <>
                        <SvgImage href={source} width={size.width} height={size.height} />
                        <SvgXml xml={marksXml} width={size.width} height={size.height} />
                        <Path
                          d={`M0 0H${size.width}V${size.height}H0Z M${displayed.crop.x} ${displayed.crop.y}h${displayed.crop.width}v${displayed.crop.height}h${-displayed.crop.width}Z`}
                          fillRule="evenodd"
                          fill="#000000"
                          fillOpacity={0.55}
                        />
                        <Rect
                          {...displayed.crop}
                          fill="none"
                          stroke="#ffffff"
                          strokeWidth={2 * pixel}
                        />
                        <ResizeHandles region={displayed.crop} size={handleSize * pixel} />
                      </>
                    ) : (
                      <>
                        <Rect
                          {...bounds!}
                          fill="none"
                          stroke="#ffffff"
                          strokeWidth={2 * pixel}
                          strokeDasharray={`${6 * pixel}`}
                        />
                        {"region" in displayed.marks[selected]! && (
                          <ResizeHandles region={bounds!} size={handleSize * pixel} />
                        )}
                      </>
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
                  ? "Drag the handles or the crop area to adjust it"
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
