import { describe, expect, it } from "vite-plus/test";
import {
  annotatedImageSvg,
  imageSelection,
  imageMarkSvg,
  applyImageGesture,
  imageHandleAtPoint,
  imageMarkAtPoint,
  imageMarkBounds,
  packImageHistory,
  unpackImageHistory,
  mosaicMark,
  mosaicGridSize,
  styleImageMark,
  pinchImageCrop,
  uncropImage,
  ImageGestureTouches,
  type ImageEdits,
  type ImageGesture,
} from "./imageAnnotation.js";

describe("image annotations", () => {
  it("normalizes reverse drags and keeps a second crop inside the first", () => {
    const crop = imageSelection(
      { x: 800, y: 650 },
      { x: 100.5, y: 50.5 },
      { x: 0, y: 0, width: 1024, height: 768 },
    );
    expect(crop).toEqual({ x: 100, y: 50, width: 700, height: 600 });
    expect(imageSelection({ x: -100, y: 25 }, { x: 900, y: 700 }, crop)).toEqual(crop);
  });

  it("exports the crop at image resolution and treats annotation text as text", () => {
    const svg = annotatedImageSvg("data:image/png;base64,AQ==", 1024, 768, {
      crop: { x: 100, y: 80, width: 400, height: 300 },
      marks: [
        {
          tool: "text",
          point: { x: 120, y: 100 },
          color: "#ef4444",
          text: '<script>alert("x")</script> & label',
        },
      ],
    });
    expect(svg).toContain('width="400" height="300" viewBox="100 80 400 300"');
    expect(svg).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; label");
    expect(svg).not.toContain("<script>");
    expect(svg.split("data:image/png;base64,AQ==")).toHaveLength(2);
  });
});

describe("editable image documents", () => {
  const original: ImageEdits = { crop: { x: 0, y: 0, width: 200, height: 100 }, marks: [] };
  function gesture(before: ImageEdits, tool: ImageGesture["tool"], selected = -1): ImageGesture {
    return {
      tool,
      before,
      start: { x: 20, y: 20 },
      points: [{ x: 20, y: 20 }],
      color: "#abcdef",
      strokeWidth: 8,
      selected,
      width: 200,
      height: 100,
      textWidth: () => 0,
    };
  }

  it("restores both undo and redo states without duplicating unchanged marks", () => {
    const box = applyImageGesture(gesture(original, "box"), { x: 80, y: 60 }, null);
    const text: ImageEdits = {
      ...box,
      marks: [
        ...box.marks,
        { tool: "text", color: "#ffffff", point: { x: 30, y: 30 }, text: "Move me" },
      ],
    };
    const packed = packImageHistory(
      "data:image/png;base64,AQ==",
      200,
      100,
      [original, box, text],
      1,
      ["#abcdef"],
    );
    const restored = unpackImageHistory(JSON.parse(JSON.stringify(packed)));
    expect(packed.marks).toHaveLength(2);
    expect(packed.index).toBe(1);
    expect(restored[packed.index - 1]).toEqual(original);
    expect(restored[packed.index]).toEqual(box);
    expect(restored[packed.index + 1]).toEqual(text);
    expect(packed.sourceDataUrl).toBe("data:image/png;base64,AQ==");
    expect(packed.customColors).toEqual(["#abcdef"]);
  });

  it("moves shapes and text while leaving the earlier undo state intact", () => {
    const box = applyImageGesture(gesture(original, "box"), { x: 80, y: 60 }, null);
    const moved = applyImageGesture(gesture(box, "select", 0), { x: 40, y: 50 }, null);
    expect(moved.marks[0]).toMatchObject({
      region: { x: 40, y: 50, width: 60, height: 40 },
      strokeWidth: 8,
    });
    expect(box.marks[0]).toMatchObject({ region: { x: 20, y: 20 } });
    const text: ImageEdits = {
      ...original,
      marks: [{ tool: "text", color: "#ffffff", point: { x: 30, y: 30 }, text: "Move me" }],
    };
    expect(
      applyImageGesture(gesture(text, "select", 0), { x: 40, y: 50 }, null).marks[0],
    ).toMatchObject({ point: { x: 50, y: 60 }, text: "Move me" });
  });

  it("erases marks along the whole stroke and keeps the source crop intact", () => {
    const box = applyImageGesture(gesture(original, "box"), { x: 80, y: 60 }, null);
    const erase = { ...gesture(box, "erase"), start: { x: 0, y: 40 }, points: [{ x: 0, y: 40 }] };
    const erased = applyImageGesture(erase, { x: 100, y: 40 }, null);
    expect(erased).toEqual(original);
    expect(box.marks).toHaveLength(1);
    expect(applyImageGesture(gesture(original, "erase"), { x: 100, y: 40 }, null)).toBe(original);
  });

  it("returns the same erase result until the eraser reaches another mark", () => {
    const boxes: ImageEdits = {
      ...original,
      marks: [
        { tool: "box", color: "#abcdef", region: { x: 10, y: 10, width: 20, height: 20 } },
        { tool: "box", color: "#abcdef", region: { x: 150, y: 10, width: 20, height: 20 } },
      ],
    };
    const erase = { ...gesture(boxes, "erase"), start: { x: 10, y: 10 }, points: [] };
    const first = applyImageGesture(erase, { x: 10, y: 20 }, null);
    expect(first.marks).toEqual([boxes.marks[1]]);
    expect(applyImageGesture(erase, { x: 80, y: 80 }, null)).toBe(first);
    expect(applyImageGesture(erase, { x: 160, y: 20 }, null).marks).toEqual([]);
  });

  it("can erase overlapping marks in the same gesture", () => {
    const box = applyImageGesture(gesture(original, "box"), { x: 80, y: 60 }, null);
    const overlapping = { ...box, marks: [...box.marks, ...box.marks] };
    const erase = { ...gesture(overlapping, "erase"), start: { x: 40, y: 40 }, points: [] };
    applyImageGesture(erase, { x: 40, y: 40 }, null);
    expect(applyImageGesture(erase, { x: 40, y: 40 }, null).marks).toEqual([]);
    expect(overlapping.marks).toHaveLength(2);
  });

  it("clips sampled mosaic tiles to the selected region and resamples when moved", () => {
    const grid = { columns: 2, rows: 1, colors: ["#ff0000", "#0000ff"] };
    const mark = mosaicMark({ x: 50, y: 10, width: 100, height: 40 }, grid, 200, 100);
    expect(mark).toMatchObject({
      cells: [
        { x: 50, y: 10, width: 50, height: 40, color: "#ff0000" },
        { x: 100, y: 10, width: 50, height: 40, color: "#0000ff" },
      ],
    });
    const moved = applyImageGesture(
      gesture({ ...original, marks: [mark] }, "select", 0),
      { x: 70, y: 20 },
      grid,
    );
    expect(moved.marks[0]).toMatchObject({
      cells: [{ x: 100, y: 10, width: 100, height: 40, color: "#0000ff" }],
    });
    expect(imageMarkSvg(mark, 200, 100)).toContain('fill="#0000ff"');
    expect(mosaicGridSize(4000, 3000)).toEqual({ columns: 64, rows: 48 });
  });

  it("uses the chosen stroke width in the exported image", () => {
    const drawn = applyImageGesture(gesture(original, "draw"), { x: 80, y: 60 }, null);
    expect(imageMarkSvg(drawn.marks[0]!, 200, 100)).toContain('stroke-width="8"');
  });

  it("curves freehand strokes through their samples instead of joining corners", () => {
    const stroke = {
      ...gesture(original, "draw"),
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 10 },
        { x: 20, y: 0 },
      ],
    };
    const svg = imageMarkSvg(applyImageGesture(stroke, { x: 30, y: 10 }, null).marks[0]!, 200, 100);
    expect(svg).toContain('d="M0 0 Q10 10 15 5 Q20 0 25 5 L30 10"');
    expect(svg).toContain('stroke-linejoin="round"');
  });

  it("adjusts the crop from its handles or by moving it, never by drawing a new one", () => {
    const resized = applyImageGesture(
      { ...gesture(original, "crop"), start: { x: 200, y: 100 }, handle: "se" },
      { x: 150, y: 80 },
      null,
    );
    expect(resized.crop).toEqual({ x: 0, y: 0, width: 150, height: 80 });
    const moved = applyImageGesture(
      { ...gesture(resized, "crop"), start: { x: 50, y: 50 } },
      { x: 120, y: 90 },
      null,
    );
    expect(moved.crop).toEqual({ x: 50, y: 20, width: 150, height: 80 });
    const outside = { ...original, crop: { x: 50, y: 20, width: 100, height: 60 } };
    expect(
      applyImageGesture(
        { ...gesture(outside, "crop"), start: { x: 5, y: 5 } },
        { x: 40, y: 15 },
        null,
      ),
    ).toBe(outside);
    expect(
      applyImageGesture(
        { ...gesture(original, "crop"), start: { x: 0, y: 0 }, handle: "nw" },
        { x: -40, y: -40 },
        null,
      ).crop,
    ).toEqual(original.crop);
    expect(imageHandleAtPoint(resized.crop, { x: 148, y: 41 }, 4)).toBe("e");
    // Touch targets wider than a small region overlap; the handle under the finger wins.
    const small = { x: 0, y: 0, width: 20, height: 20 };
    expect(imageHandleAtPoint(small, { x: 19, y: 9 }, 28)).toBe("e");
    expect(imageHandleAtPoint(small, { x: 22, y: 23 }, 28)).toBe("se");
    expect(imageHandleAtPoint(small, { x: 60, y: 60 }, 28)).toBeUndefined();
  });

  it("resizes a selected shape from a handle without moving its other edges", () => {
    const box = applyImageGesture(gesture(original, "box"), { x: 80, y: 60 }, null);
    const resized = applyImageGesture(
      { ...gesture(box, "select", 0), start: { x: 20, y: 20 }, handle: "nw" },
      { x: 10, y: 30 },
      null,
    );
    expect(resized.marks[0]).toMatchObject({ region: { x: 10, y: 30, width: 70, height: 30 } });
    expect(box.marks[0]).toMatchObject({ region: { x: 20, y: 20, width: 60, height: 40 } });
  });

  it("stops a dragged handle at the opposite edge instead of snapping back", () => {
    const crop = { ...original, crop: { x: 50, y: 20, width: 100, height: 60 } };
    const drag = (to: { x: number; y: number }) =>
      applyImageGesture(
        { ...gesture(crop, "crop"), start: { x: 150, y: 50 }, handle: "e" },
        to,
        null,
      ).crop;
    expect(drag({ x: 51, y: 50 })).toEqual({ x: 50, y: 20, width: 2, height: 60 });
    expect(drag({ x: 0, y: 50 })).toEqual({ x: 50, y: 20, width: 2, height: 60 });
    expect(drag({ x: 400, y: 50 })).toEqual({ x: 50, y: 20, width: 150, height: 60 });
  });

  it("bounds text by its measured width, hanging below its anchor", () => {
    const text = {
      tool: "text",
      color: "#ffffff",
      point: { x: 30, y: 30 },
      text: "WWW",
    } as const;
    // Stands in for the client's font measurement: wide glyphs measure wider than narrow ones.
    const textWidth = (value: string, fontSize: number) =>
      value === "WWW" ? 2.8 * fontSize : 0.8 * fontSize;
    expect(imageMarkBounds(text, 1000, 500, textWidth)).toEqual({
      x: 30,
      y: 30,
      width: 56,
      height: 20,
    });
    expect(imageMarkSvg(text, 1000, 500)).toContain('alignment-baseline="hanging"');
    expect(imageMarkAtPoint([text], { x: 84, y: 45 }, 1000, 500, textWidth)).toBe(0);
    expect(imageMarkAtPoint([text], { x: 90, y: 45 }, 1000, 500, textWidth)).toBe(-1);
    expect(imageMarkAtPoint([text], { x: 35, y: 25 }, 1000, 500, textWidth)).toBe(-1);
    expect(
      imageMarkAtPoint([{ ...text, text: "iii" }], { x: 84, y: 45 }, 1000, 500, textWidth),
    ).toBe(-1);
  });

  it("restyles only the selected mark and keeps style a mark cannot show off it", () => {
    const box = applyImageGesture(gesture(original, "box"), { x: 80, y: 60 }, null);
    const marks: ImageEdits = {
      ...box,
      marks: [
        ...box.marks,
        { tool: "text", color: "#ffffff", point: { x: 30, y: 30 }, text: "Label" },
        mosaicMark(
          { x: 0, y: 0, width: 50, height: 50 },
          { columns: 1, rows: 1, colors: ["#000"] },
          200,
          100,
        ),
      ],
    };
    const thicker = styleImageMark(marks, 0, { strokeWidth: 12 });
    const recolored = styleImageMark(thicker, 0, { color: "#00ff00" });
    expect(recolored.marks[0]).toMatchObject({ color: "#00ff00", strokeWidth: 12 });
    expect(recolored.marks.slice(1)).toEqual(marks.marks.slice(1));
    expect(recolored.marks[1]).toBe(marks.marks[1]);
    expect(marks.marks[0]).toMatchObject({ color: "#abcdef", strokeWidth: 8 });
    expect(styleImageMark(marks, 1, { strokeWidth: 12 })).toBe(marks);
    expect(styleImageMark(marks, 1, { color: "#00ff00" }).marks[1]).toEqual({
      ...marks.marks[1],
      color: "#00ff00",
    });
    expect(styleImageMark(marks, 2, { color: "#00ff00" })).toBe(marks);
    expect(styleImageMark(marks, 0, { color: "#abcdef" })).toBe(marks);
    const restored = unpackImageHistory(
      JSON.parse(
        JSON.stringify(packImageHistory("data:,", 200, 100, [marks, thicker, recolored], 2, [])),
      ),
    );
    expect(restored).toEqual([marks, thicker, recolored]);
  });

  it("follows only the touch that started a gesture", () => {
    const touches = new ImageGestureTouches(gesture(original, "box"), 1, 0);
    expect(touches.down(2, { x: 150, y: 90 })).toBe(false);
    expect(touches.move(2, { x: 150, y: 90 })).toBe(false);
    expect(touches.up(2, { x: 150, y: 90 })).toBe(false);
    expect(touches.move(1, { x: 60, y: 50 })).toBe(true);
    expect(touches.up(1, { x: 80, y: 60 })).toBe(true);
    expect(touches.edits(null).marks[0]).toMatchObject({
      region: { x: 20, y: 20, width: 60, height: 40 },
    });
  });

  it("scales a pinched crop around the fingers' midpoint and keeps it inside the image", () => {
    const image = { width: 400, height: 200 };
    const crop = { x: 100, y: 50, width: 200, height: 100 };
    const pinch = (from: { x: number; y: number }[], to: { x: number; y: number }[]) =>
      pinchImageCrop(crop, from, to, image.width, image.height);
    // Spreading to twice the distance halves the crop; the midpoint keeps its place in it.
    expect(
      pinch(
        [
          { x: 150, y: 100 },
          { x: 250, y: 100 },
        ],
        [
          { x: 100, y: 100 },
          { x: 300, y: 100 },
        ],
      ),
    ).toEqual({ x: 150, y: 75, width: 100, height: 50 });
    // Pinching in grows it only until it spans the image, keeping its aspect ratio.
    expect(
      pinch(
        [
          { x: 100, y: 100 },
          { x: 300, y: 100 },
        ],
        [
          { x: 190, y: 100 },
          { x: 210, y: 100 },
        ],
      ),
    ).toEqual({ x: 0, y: 0, width: 400, height: 200 });
    // Moving the midpoint moves the crop with it, up to the image edge.
    expect(pinch([{ x: 200, y: 100 }], [{ x: 400, y: 100 }])).toEqual({
      ...crop,
      x: 200,
    });
    // Two fingers that start together give no scale to follow.
    expect(
      pinch(
        [
          { x: 200, y: 100 },
          { x: 200, y: 100 },
        ],
        [
          { x: 150, y: 100 },
          { x: 250, y: 100 },
        ],
      ),
    ).toEqual(crop);
  });

  it("keeps a crop in place as fingers join and leave, ignoring a third", () => {
    const before = { ...original, crop: { x: 50, y: 25, width: 100, height: 50 } };
    const touches = new ImageGestureTouches(
      { ...gesture(before, "crop"), start: { x: 80, y: 50 } },
      1,
      0,
    );
    touches.move(1, { x: 90, y: 50 });
    const moved = touches.edits(null).crop;
    expect(moved).toEqual({ x: 60, y: 25, width: 100, height: 50 });
    expect(touches.down(2, { x: 130, y: 50 })).toBe(true);
    expect(touches.edits(null).crop).toEqual(moved);
    expect(touches.down(3, { x: 10, y: 10 })).toBe(false);
    expect(touches.move(3, { x: 0, y: 0 })).toBe(false);
    // Spread from 40 to 80 apart around (110, 50).
    touches.move(1, { x: 70, y: 50 });
    touches.move(2, { x: 150, y: 50 });
    const pinched = touches.edits(null).crop;
    expect(pinched).toEqual({ x: 85, y: 38, width: 50, height: 25 });
    expect(touches.up(1, { x: 70, y: 50 })).toBe(false);
    expect(touches.edits(null).crop).toEqual(pinched);
    touches.move(2, { x: 160, y: 50 });
    expect(touches.edits(null).crop).toEqual({ ...pinched, x: 95 });
    expect(touches.up(2, { x: 160, y: 50 })).toBe(true);
  });

  it("treats a crop touch that stays within the slop as a tap that changes nothing", () => {
    const tap = new ImageGestureTouches(
      { ...gesture(original, "crop"), start: { x: 200, y: 100 }, handle: "se" },
      1,
      6,
    );
    tap.up(1, { x: 196, y: 97 });
    expect(tap.tap).toBe(true);
    expect(tap.edits(null)).toBe(original);
    const drag = new ImageGestureTouches(
      { ...gesture(original, "crop"), start: { x: 200, y: 100 }, handle: "se" },
      1,
      6,
    );
    drag.move(1, { x: 150, y: 80 });
    drag.up(1, { x: 197, y: 98 });
    expect(drag.tap).toBe(false);
    const pinch = new ImageGestureTouches(
      { ...gesture(original, "crop"), start: { x: 200, y: 100 }, handle: "se" },
      1,
      6,
    );
    pinch.down(2, { x: 100, y: 50 });
    expect(pinch.tap).toBe(false);
    expect(uncropImage(original, 200, 100)).toBe(original);
    expect(uncropImage(drag.edits(null), 200, 100)).toEqual(original);
  });
});
