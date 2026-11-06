import { useCallback, useState } from "react";
import { Pressable, View } from "react-native";
import ImageViewing from "react-native-image-viewing";
import { SafeAreaView } from "react-native-safe-area-context";
import type { DraftComposerImageAttachment } from "../lib/composerImages";
import { replaceComposerDraftImage } from "../state/use-composer-drafts";
import { AppText as Text } from "./AppText";
import { SymbolView } from "./AppSymbol";
import { ImageAnnotationEditor } from "./ImageAnnotationEditor";

export function ComposerImagePreview({
  image,
  draftKey,
  onClose,
}: {
  image: DraftComposerImageAttachment;
  draftKey: string;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const Header = useCallback(
    () => (
      <SafeAreaView edges={["top"]}>
        <View className="flex-row items-center justify-between px-4 py-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close image preview"
            onPress={onClose}
            className="size-11 items-center justify-center rounded-full bg-black/55"
          >
            <SymbolView name="xmark" size={20} tintColor="#ffffff" type="monochrome" />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit image"
            onPress={() => setEditing(true)}
            className="h-11 flex-row items-center gap-2 rounded-full bg-black/55 px-4"
          >
            <SymbolView name="pencil" size={18} tintColor="#ffffff" type="monochrome" />
            <Text style={{ color: "#ffffff" }}>Edit image</Text>
          </Pressable>
        </View>
        {editing && (
          <ImageAnnotationEditor
            image={image}
            onClose={() => setEditing(false)}
            onSave={(replacement) => {
              replaceComposerDraftImage(draftKey, image.id, replacement);
              onClose();
            }}
          />
        )}
      </SafeAreaView>
    ),
    [draftKey, editing, image, onClose],
  );

  return (
    <ImageViewing
      images={[{ uri: image.previewUri }]}
      imageIndex={0}
      visible
      onRequestClose={onClose}
      HeaderComponent={Header}
      swipeToCloseEnabled
      doubleTapToZoomEnabled
    />
  );
}
