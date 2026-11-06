import { describe, expect, it } from "vite-plus/test";
import {
  annotatedImageSvg,
  imageSelection,
  imageMarkSvg,
  applyImageGesture,
  packImageHistory,
  unpackImageHistory,
  mosaicMark,
  mosaicGridSize,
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
});
