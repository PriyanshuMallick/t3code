import { useState } from "react";
import type { DraftComposerImageAttachment } from "../lib/composerImages";
import { replaceComposerDraftImage } from "../state/use-composer-drafts";
import { ImageAnnotationEditor } from "./ImageAnnotationEditor";

export function ComposerImagePreview({
  image,
  images,
  draftKey,
  onClose,
}: {
  image: DraftComposerImageAttachment;
  images: ReadonlyArray<DraftComposerImageAttachment>;
  draftKey: string;
  onClose: () => void;
}) {
  const [selectedId, setSelectedId] = useState(image.id);
  const index = Math.max(
    0,
    images.findIndex((entry) => entry.id === selectedId),
  );
  const selected = images[index];
  if (!selected) return null;
  function navigate(direction: -1 | 1) {
    setSelectedId(images[(index + direction + images.length) % images.length]!.id);
  }
  return (
    <ImageAnnotationEditor
      key={selected.id}
      image={selected}
      imageIndex={index}
      imageCount={images.length}
      onClose={onClose}
      onNavigate={navigate}
      onSave={(replacement, direction) => {
        replaceComposerDraftImage(draftKey, selected.id, replacement);
        if (direction === undefined) onClose();
        else navigate(direction);
      }}
    />
  );
}
