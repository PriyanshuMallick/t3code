import { useEffect, useRef, useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  TextInput,
  View,
  type GestureResponderEvent,
} from "react-native";
import Svg, { SvgXml, Image as SvgImage } from "react-native-svg";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  imageMarkSvg,
  imageSelection,
  type AnnotationTool,
  type ImageEdits,
  type ImageMark,
  type ImagePoint,
} from "@t3tools/client-runtime/image-annotation";
import { PROVIDER_SEND_TURN_MAX_IMAGE_BYTES } from "@t3tools/contracts";
import type { DraftComposerImageAttachment } from "../lib/composerImages";
import { estimateBase64ByteSize } from "../lib/base64";
import { uuidv4 } from "../lib/uuid";
import { AppText as Text } from "./AppText";
import IconX from "@tabler/icons-react-native/IconX";
import IconArrowBackUp from "@tabler/icons-react-native/IconArrowBackUp";
import IconArrowForwardUp from "@tabler/icons-react-native/IconArrowForwardUp";
import IconCrop from "@tabler/icons-react-native/IconCrop";
import IconPencil from "@tabler/icons-react-native/IconPencil";
import IconTypography from "@tabler/icons-react-native/IconTypography";
import IconSquare from "@tabler/icons-react-native/IconSquare";
import IconCircle from "@tabler/icons-react-native/IconCircle";

const tools = [
  { value: "crop", label: "Crop", icon: IconCrop },
  { value: "box", label: "Box", icon: IconSquare },
  { value: "circle", label: "Circle", icon: IconCircle },
  { value: "draw", label: "Draw", icon: IconPencil },
  { value: "text", label: "Text", icon: IconTypography },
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
  image: DraftComposerImageAttachment;
  onSave: (image: DraftComposerImageAttachment) => void;
  onClose: () => void;
}) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [layout, setLayout] = useState({ width: 1, height: 1 });
  const [history, setHistory] = useState<ImageEdits[]>([]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [tool, setTool] = useState<AnnotationTool>("draw");
  const [color, setColor] = useState("#ef4444");
  const [text, setText] = useState("");
  const [pending, setPending] = useState<ImageMark | null>(null);
  const [selection, setSelection] = useState<ReturnType<typeof imageSelection> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const svg = useRef<Svg | null>(null);
  const gesture = useRef<{ start: ImagePoint; points: ImagePoint[] } | null>(null);
  const edits = history[historyIndex];
  function commit(next: ImageEdits) {
    setHistory([...history.slice(0, historyIndex + 1), next]);
    setHistoryIndex(historyIndex + 1);
  }
  const canvasSize = edits
    ? {
        width: Math.min(layout.width, (layout.height * edits.crop.width) / edits.crop.height),
        height: Math.min(layout.height, (layout.width * edits.crop.height) / edits.crop.width),
      }
    : layout;

  useEffect(() => {
    let cancelled = false;
    Image.getSize(image.dataUrl)
      .then(({ width, height }) => {
        if (cancelled) return;
        setSize({ width, height });
        setHistory([{ crop: { x: 0, y: 0, width, height }, marks: [] }]);
      })
      .catch(() => {
        if (!cancelled) setError("Could not open this image for editing.");
      });
    return () => {
      cancelled = true;
    };
  }, [image.dataUrl]);

  function point(event: GestureResponderEvent): ImagePoint {
    const crop = edits!.crop;
    return {
      x: Math.max(
        crop.x,
        Math.min(
          crop.x + crop.width,
          crop.x + (event.nativeEvent.locationX / canvasSize.width) * crop.width,
        ),
      ),
      y: Math.max(
        crop.y,
        Math.min(
          crop.y + crop.height,
          crop.y + (event.nativeEvent.locationY / canvasSize.height) * crop.height,
        ),
      ),
    };
  }

  function finish(event: GestureResponderEvent) {
    const active = gesture.current;
    if (!active || !edits) return;
    const end = point(event);
    const region = imageSelection(active.start, end, edits.crop);
    if (tool === "crop") {
      if (region.width >= 2 && region.height >= 2) commit({ ...edits, crop: region });
    } else if (tool === "draw") {
      commit({
        ...edits,
        marks: [...edits.marks, { tool, color, points: [...active.points, end] }],
      });
    } else if ((tool === "box" || tool === "circle") && region.width >= 2 && region.height >= 2) {
      commit({ ...edits, marks: [...edits.marks, { tool, color, region }] });
    }
    gesture.current = null;
    setPending(null);
    setSelection(null);
  }

  function save() {
    if (!edits || !svg.current || saving) return;
    setSaving(true);
    setError(null);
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
          onSave({
            type: "image",
            id: uuidv4(),
            name: `${image.name.replace(/\.[^.]+$/, "")}-edited.png`,
            mimeType: "image/png",
            sizeBytes,
            dataUrl,
            previewUri: dataUrl,
          });
          setSaving(false);
        },
        { width: edits.crop.width, height: edits.crop.height },
      );
    } catch {
      setError("Could not save the edited image.");
      setSaving(false);
    }
  }

  const displayedEdits = edits
    ? {
        ...edits,
        marks: [
          ...edits.marks,
          ...(pending ? [pending] : []),
          ...(selection ? [{ tool: "box" as const, color: "#ffffff", region: selection }] : []),
        ],
      }
    : null;
  return (
    <Modal
      visible
      animationType="fade"
      onRequestClose={() => {
        if (!saving) onClose();
      }}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: "#181a1a" }}>
          <View className="flex-row items-center justify-between px-4 py-3">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel image editing"
              onPress={onClose}
              disabled={saving}
              className="size-11 items-center justify-center rounded-full"
            >
              <IconX size={24} color="#c3c7c7" />
            </Pressable>
            <View className="flex-row items-center gap-3">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Undo"
                onPress={() => setHistoryIndex(historyIndex - 1)}
                disabled={historyIndex === 0 || saving}
                className="size-11 items-center justify-center rounded-full"
                style={{ opacity: historyIndex === 0 ? 0.3 : 1 }}
              >
                <IconArrowBackUp size={24} color="#c3c7c7" />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Redo"
                onPress={() => setHistoryIndex(historyIndex + 1)}
                disabled={historyIndex >= history.length - 1 || saving}
                className="size-11 items-center justify-center rounded-full"
                style={{ opacity: historyIndex >= history.length - 1 ? 0.3 : 1 }}
              >
                <IconArrowForwardUp size={24} color="#c3c7c7" />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Save image"
                onPress={save}
                disabled={historyIndex === 0 || saving || gesture.current !== null}
                className="h-11 items-center justify-center rounded-full px-6"
                style={{ backgroundColor: "#eeeeee", opacity: historyIndex === 0 ? 0.4 : 1 }}
              >
                <Text style={{ color: "#181a1a" }} className="font-t3-bold">
                  {saving ? "Saving..." : "Save"}
                </Text>
              </Pressable>
            </View>
          </View>
          <View
            className="min-h-0 flex-1 items-center justify-center p-3"
            onLayout={(event) =>
              setLayout({
                width: event.nativeEvent.layout.width - 24,
                height: event.nativeEvent.layout.height - 24,
              })
            }
          >
            {size && edits && displayedEdits ? (
              <View
                style={canvasSize}
                onStartShouldSetResponder={() => !saving}
                onResponderGrant={(event) => {
                  const start = point(event);
                  if (tool === "text") {
                    if (text.trim())
                      commit({
                        ...edits,
                        marks: [...edits.marks, { tool, color, point: start, text: text.trim() }],
                      });
                    return;
                  }
                  gesture.current = { start, points: [start] };
                }}
                onResponderMove={(event) => {
                  const active = gesture.current;
                  if (!active) return;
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
                onResponderRelease={finish}
                onResponderTerminate={() => {
                  gesture.current = null;
                  setPending(null);
                  setSelection(null);
                }}
              >
                <Svg
                  ref={svg}
                  width="100%"
                  height="100%"
                  viewBox={`${edits.crop.x} ${edits.crop.y} ${edits.crop.width} ${edits.crop.height}`}
                >
                  <SvgImage href={image.dataUrl} width={size.width} height={size.height} />
                  <SvgXml
                    xml={`<svg>${displayedEdits.marks.map((mark) => imageMarkSvg(mark, size.width, size.height)).join("")}</svg>`}
                    width={size.width}
                    height={size.height}
                  />
                </Svg>
              </View>
            ) : (
              <Text className="text-foreground-muted">
                {error ? "Image unavailable" : "Opening image..."}
              </Text>
            )}
          </View>

          <View className="items-center gap-6 px-4 pb-5 pt-3">
            {tool === "text" && (
              <TextInput
                accessibilityLabel="Annotation text"
                placeholder="Write text, then tap to place it"
                placeholderTextColor="#a0a4a4"
                value={text}
                onChangeText={setText}
                style={{ color: "#eeeeee", backgroundColor: "#303333" }}
                className="w-full rounded-xl p-3"
                editable={!saving}
                returnKeyType="done"
              />
            )}
            {tool !== "crop" ? (
              <View className="flex-row gap-5">
                {colors.map((entry) => (
                  <Pressable
                    key={entry.value}
                    accessibilityRole="button"
                    accessibilityLabel={entry.name}
                    accessibilityState={{ selected: color === entry.value }}
                    onPress={() => setColor(entry.value)}
                    disabled={saving}
                    hitSlop={7}
                    className="size-7 rounded-full border-2"
                    style={{
                      backgroundColor: entry.value,
                      borderColor: color === entry.value ? "#a0a4a4" : "transparent",
                    }}
                  />
                ))}
              </View>
            ) : (
              <Text style={{ color: "#a0a4a4" }} className="text-xs">
                Drag over the area to keep
              </Text>
            )}
            <View className="w-full flex-row justify-evenly">
              {tools.map(({ value, label, icon: Icon }) => (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ selected: tool === value }}
                  onPress={() => setTool(value)}
                  disabled={saving}
                  className="items-center gap-2"
                >
                  <View
                    className="size-12 items-center justify-center rounded-full"
                    style={{ backgroundColor: tool === value ? "#eeeeee" : "#303333" }}
                  >
                    <Icon size={24} color={tool === value ? "#181a1a" : "#c3c7c7"} />
                  </View>
                  <Text style={{ color: "#c3c7c7" }} className="text-xs">
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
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
