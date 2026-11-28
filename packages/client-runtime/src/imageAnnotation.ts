import * as Schema from "effect/Schema";

export type AnnotationTool =
  | "select"
  | "crop"
  | "box"
  | "circle"
  | "draw"
  | "text"
  | "erase"
  | "mosaic";
export interface ImagePoint {
  x: number;
  y: number;
}
export interface ImageRegion extends ImagePoint {
  width: number;
  height: number;
}
export type ImageMark =
  | { tool: "box" | "circle"; color: string; strokeWidth?: number | undefined; region: ImageRegion }
  | {
      tool: "draw";
      color: string;
      strokeWidth?: number | undefined;
      points: ReadonlyArray<ImagePoint>;
    }
  | { tool: "text"; color: string; point: ImagePoint; text: string }
  | { tool: "mosaic"; region: ImageRegion; cells: ReadonlyArray<ImageRegion & { color: string }> };
export interface ImageEdits {
  crop: ImageRegion;
  marks: ReadonlyArray<ImageMark>;
}

const pointSchema = Schema.Struct({ x: Schema.Number, y: Schema.Number });
const regionSchema = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
});
const markSchema = Schema.Union([
  Schema.Struct({
    tool: Schema.Literals(["box", "circle"]),
    color: Schema.String,
    strokeWidth: Schema.optional(Schema.Number),
    region: regionSchema,
  }),
  Schema.Struct({
    tool: Schema.Literal("draw"),
    color: Schema.String,
    strokeWidth: Schema.optional(Schema.Number),
    points: Schema.Array(pointSchema),
  }),
  Schema.Struct({
    tool: Schema.Literal("text"),
    color: Schema.String,
    point: pointSchema,
    text: Schema.String,
  }),
  Schema.Struct({
    tool: Schema.Literal("mosaic"),
    region: regionSchema,
    cells: Schema.Array(
      Schema.Struct({
        x: Schema.Number,
        y: Schema.Number,
        width: Schema.Number,
        height: Schema.Number,
        color: Schema.String,
      }),
    ),
  }),
]);

export const ImageAnnotationDocumentSchema = Schema.Struct({
  sourceDataUrl: Schema.String,
  width: Schema.Number,
  height: Schema.Number,
  marks: Schema.Array(markSchema),
  history: Schema.Array(Schema.Struct({ crop: regionSchema, marks: Schema.Array(Schema.Number) })),
  index: Schema.Number,
  customColors: Schema.Array(Schema.String),
});
export type ImageAnnotationDocument = typeof ImageAnnotationDocumentSchema.Type;

export function packImageHistory(
  sourceDataUrl: string,
  width: number,
  height: number,
  history: ReadonlyArray<ImageEdits>,
  index: number,
  customColors: ReadonlyArray<string>,
): ImageAnnotationDocument {
  const marks: ImageMark[] = [];
  const ids = new Map<ImageMark, number>();
  return {
    sourceDataUrl,
    width,
    height,
    customColors,
    index,
    marks,
    history: history.map((state) => ({
      crop: state.crop,
      marks: state.marks.map((mark) => {
        let id = ids.get(mark);
        if (id === undefined) {
          id = marks.length;
          ids.set(mark, id);
          marks.push(mark);
        }
        return id;
      }),
    })),
  };
}

export function unpackImageHistory(document: ImageAnnotationDocument): ImageEdits[] {
  return document.history.map((state) => ({
    crop: state.crop,
    marks: state.marks.flatMap((id) => (document.marks[id] ? [document.marks[id]!] : [])),
  }));
}

export const imageAnnotationColors = [
  { name: "Black", value: "#171717" },
  { name: "Gray", value: "#9ca3af" },
  { name: "White", value: "#ffffff" },
  { name: "Cyan", value: "#22d3ee" },
  { name: "Green", value: "#4ade80" },
  { name: "Purple", value: "#c084fc" },
  { name: "Orange", value: "#fb923c" },
  { name: "Red", value: "#ef4444" },
  { name: "Yellow", value: "#facc15" },
] as const;

export interface MosaicGrid {
  columns: number;
  rows: number;
  colors: ReadonlyArray<string>;
}

export function mosaicGridSize(width: number, height: number) {
  const block = Math.max(1, Math.ceil(Math.max(width, height) / 64));
  return { columns: Math.ceil(width / block), rows: Math.ceil(height / block) };
}

export function mosaicGridColors(pixels: ArrayLike<number>): string[] {
  const colors: string[] = [];
  for (let i = 0; i < pixels.length; i += 4)
    colors.push(
      `rgba(${pixels[i]},${pixels[i + 1]},${pixels[i + 2]},${(pixels[i + 3] ?? 255) / 255})`,
    );
  return colors;
}

export function mosaicMark(
  region: ImageRegion,
  grid: MosaicGrid,
  width: number,
  height: number,
): ImageMark {
  const cells: Array<ImageRegion & { color: string }> = [];
  const cellWidth = width / grid.columns;
  const cellHeight = height / grid.rows;
  for (
    let row = Math.max(0, Math.floor(region.y / cellHeight));
    row < Math.min(grid.rows, Math.ceil((region.y + region.height) / cellHeight));
    row++
  ) {
    for (
      let column = Math.max(0, Math.floor(region.x / cellWidth));
      column < Math.min(grid.columns, Math.ceil((region.x + region.width) / cellWidth));
      column++
    ) {
      const x = Math.max(region.x, column * cellWidth);
      const y = Math.max(region.y, row * cellHeight);
      cells.push({
        x,
        y,
        width: Math.min(region.x + region.width, (column + 1) * cellWidth) - x,
        height: Math.min(region.y + region.height, (row + 1) * cellHeight) - y,
        color: grid.colors[row * grid.columns + column] ?? "#000000",
      });
    }
  }
  return { tool: "mosaic", region, cells };
}

export function imageTextSize(width: number, height: number): number {
  return Math.max(18, Math.min(width, height) / 25);
}

/** Font every client renders text marks with, so measurements match the drawn glyphs. */
export const imageTextFont = { family: "sans-serif", weight: "600" } as const;

/** Advance width of `text` at `fontSize` in image units, measured by the client in `imageTextFont`. */
export type ImageTextWidth = (text: string, fontSize: number) => number;

/** Stroke width a mark renders with; marks saved without one use a size relative to the image. */
export function imageMarkStrokeWidth(mark: ImageMark, width: number, height: number): number {
  return (
    ("strokeWidth" in mark ? mark.strokeWidth : undefined) ??
    Math.max(2, Math.min(width, height) / 200)
  );
}

/** Changes one mark's color or stroke width. Text takes color only; mosaic has no style. */
export function styleImageMark(
  edits: ImageEdits,
  index: number,
  style: { color: string } | { strokeWidth: number },
): ImageEdits {
  const mark = edits.marks[index];
  if (!mark || mark.tool === "mosaic") return edits;
  const color = "color" in style ? style.color : mark.color;
  let next: ImageMark;
  if (mark.tool === "text") {
    if (color === mark.color) return edits;
    next = { ...mark, color };
  } else {
    const strokeWidth = "strokeWidth" in style ? style.strokeWidth : mark.strokeWidth;
    if (color === mark.color && strokeWidth === mark.strokeWidth) return edits;
    next = { ...mark, color, strokeWidth };
  }
  return { ...edits, marks: edits.marks.map((entry, i) => (i === index ? next : entry)) };
}

export function imageMarkBounds(
  mark: ImageMark,
  width: number,
  height: number,
  textWidth: ImageTextWidth,
): ImageRegion {
  if ("region" in mark) return mark.region;
  if (mark.tool === "text") {
    const fontSize = imageTextSize(width, height);
    // Text renders from a hanging baseline, so the point is its top edge.
    return { ...mark.point, width: textWidth(mark.text, fontSize), height: fontSize };
  }
  const xs = mark.points.map((point) => point.x);
  const ys = mark.points.map((point) => point.y);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
}

function segmentDistance(point: ImagePoint, start: ImagePoint, end: ImagePoint): number {
  const dx = end.x - start.x,
    dy = end.y - start.y;
  const position = Math.max(
    0,
    Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy || 1)),
  );
  return Math.hypot(point.x - start.x - position * dx, point.y - start.y - position * dy);
}

export function imageMarkAtPoint(
  marks: ReadonlyArray<ImageMark>,
  point: ImagePoint,
  width: number,
  height: number,
  textWidth: ImageTextWidth,
  radius = 0,
  excluded?: ReadonlySet<number>,
): number {
  for (let index = marks.length - 1; index >= 0; index--) {
    if (excluded?.has(index)) continue;
    const mark = marks[index]!;
    if (mark.tool === "draw") {
      const distance = radius + imageMarkStrokeWidth(mark, width, height) / 2;
      if (
        mark.points.some(
          (end, i) => segmentDistance(point, mark.points[Math.max(0, i - 1)]!, end) <= distance,
        )
      )
        return index;
    } else {
      const region = imageMarkBounds(mark, width, height, textWidth);
      if (
        point.x >= region.x - radius &&
        point.x <= region.x + region.width + radius &&
        point.y >= region.y - radius &&
        point.y <= region.y + region.height + radius
      )
        return index;
    }
  }
  return -1;
}

export type ImageHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
export const imageHandles: ReadonlyArray<ImageHandle> = [
  "nw",
  "n",
  "ne",
  "e",
  "se",
  "s",
  "sw",
  "w",
];

export function imageHandlePoint(region: ImageRegion, handle: ImageHandle): ImagePoint {
  return {
    x: handle.includes("w")
      ? region.x
      : handle.includes("e")
        ? region.x + region.width
        : region.x + region.width / 2,
    y: handle.includes("n")
      ? region.y
      : handle.includes("s")
        ? region.y + region.height
        : region.y + region.height / 2,
  };
}

/** Returns the resize handle of `region` nearest to `point` within `radius`, if any. */
export function imageHandleAtPoint(
  region: ImageRegion,
  point: ImagePoint,
  radius: number,
): ImageHandle | undefined {
  let nearest: ImageHandle | undefined;
  let nearestDistance = Infinity;
  for (const handle of imageHandles) {
    const at = imageHandlePoint(region, handle);
    const distance = Math.hypot(at.x - point.x, at.y - point.y);
    if (
      Math.abs(at.x - point.x) <= radius &&
      Math.abs(at.y - point.y) <= radius &&
      distance < nearestDistance
    ) {
      nearest = handle;
      nearestDistance = distance;
    }
  }
  return nearest;
}

/** Moves the dragged edges inside `bounds`, stopping them short of the opposite edges. */
function resizeRegion(
  region: ImageRegion,
  handle: ImageHandle,
  dx: number,
  dy: number,
  bounds: ImageRegion,
): ImageRegion {
  let left = region.x,
    right = region.x + region.width,
    top = region.y,
    bottom = region.y + region.height;
  if (handle.includes("w")) left = Math.min(right - 2, Math.max(bounds.x, Math.round(left + dx)));
  if (handle.includes("e"))
    right = Math.max(left + 2, Math.min(bounds.x + bounds.width, Math.round(right + dx)));
  if (handle.includes("n")) top = Math.min(bottom - 2, Math.max(bounds.y, Math.round(top + dy)));
  if (handle.includes("s"))
    bottom = Math.max(top + 2, Math.min(bounds.y + bounds.height, Math.round(bottom + dy)));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export interface ImageGesture {
  tool: Exclude<AnnotationTool, "text">;
  before: ImageEdits;
  start: ImagePoint;
  points: ImagePoint[];
  color: string;
  strokeWidth: number;
  selected: number;
  width: number;
  height: number;
  handle?: ImageHandle | undefined;
  textWidth: ImageTextWidth;
  eraser?: { point: ImagePoint; erased: Set<number>; edits: ImageEdits };
}

export function applyImageGesture(
  gesture: ImageGesture,
  end: ImagePoint,
  grid: MosaicGrid | null,
): ImageEdits {
  const { before, tool, color, strokeWidth, width, height, handle } = gesture;
  const region = imageSelection(gesture.start, end, before.crop);
  const dx = end.x - gesture.start.x,
    dy = end.y - gesture.start.y;
  if (tool === "crop") {
    const { crop } = before;
    if (dx === 0 && dy === 0) return before;
    if (handle) {
      return { ...before, crop: resizeRegion(crop, handle, dx, dy, { x: 0, y: 0, width, height }) };
    }
    const inside =
      gesture.start.x >= crop.x &&
      gesture.start.x <= crop.x + crop.width &&
      gesture.start.y >= crop.y &&
      gesture.start.y <= crop.y + crop.height;
    if (!inside) return before;
    return {
      ...before,
      crop: {
        ...crop,
        x: Math.round(Math.max(0, Math.min(width - crop.width, crop.x + dx))),
        y: Math.round(Math.max(0, Math.min(height - crop.height, crop.y + dy))),
      },
    };
  }
  if (tool === "select") {
    const mark = before.marks[gesture.selected];
    if (!mark) return before;
    if (dx === 0 && dy === 0) return before;
    let moved: ImageMark;
    if (mark.tool === "text")
      moved = { ...mark, point: { x: mark.point.x + dx, y: mark.point.y + dy } };
    else if (mark.tool === "draw")
      moved = {
        ...mark,
        points: mark.points.map((point) => ({ x: point.x + dx, y: point.y + dy })),
      };
    else {
      const shifted = handle
        ? resizeRegion(mark.region, handle, dx, dy, before.crop)
        : { ...mark.region, x: mark.region.x + dx, y: mark.region.y + dy };
      moved =
        mark.tool === "mosaic"
          ? grid
            ? mosaicMark(shifted, grid, width, height)
            : mark
          : { ...mark, region: shifted };
    }
    return {
      ...before,
      marks: before.marks.map((entry, i) => (i === gesture.selected ? moved : entry)),
    };
  }
  if (tool === "erase") {
    const eraser = (gesture.eraser ??= {
      point: gesture.start,
      erased: new Set<number>(),
      edits: before,
    });
    const previous = eraser.point;
    const { erased } = eraser;
    const steps = Math.max(
      1,
      Math.ceil(Math.hypot(end.x - previous.x, end.y - previous.y) / Math.max(1, strokeWidth / 2)),
    );
    for (let step = 0; step <= steps; step++) {
      const at = {
        x: previous.x + ((end.x - previous.x) * step) / steps,
        y: previous.y + ((end.y - previous.y) * step) / steps,
      };
      const index = imageMarkAtPoint(
        before.marks,
        at,
        width,
        height,
        gesture.textWidth,
        strokeWidth / 2,
        erased,
      );
      if (index >= 0) erased.add(index);
    }
    eraser.point = end;
    // Returns the previous result until another mark is erased, so a client keeping it as state
    // skips the render.
    if (before.marks.length - eraser.edits.marks.length !== erased.size)
      eraser.edits = { ...before, marks: before.marks.filter((_, index) => !erased.has(index)) };
    return eraser.edits;
  }
  if (tool === "draw")
    return {
      ...before,
      marks: [...before.marks, { tool, color, strokeWidth, points: [...gesture.points, end] }],
    };
  if (region.width < 2 || region.height < 2) return before;
  if (tool === "mosaic")
    return grid
      ? { ...before, marks: [...before.marks, mosaicMark(region, grid, width, height)] }
      : before;
  return { ...before, marks: [...before.marks, { tool, color, strokeWidth, region }] };
}

function sameRegion(a: ImageRegion, b: ImageRegion): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/** `edits` with the crop reset to the whole image. */
export function uncropImage(edits: ImageEdits, width: number, height: number): ImageEdits {
  const crop = { x: 0, y: 0, width, height };
  return sameRegion(edits.crop, crop) ? edits : { ...edits, crop };
}

function center(points: ReadonlyArray<ImagePoint>): ImagePoint {
  return {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
  };
}

function spread(points: ReadonlyArray<ImagePoint>): number {
  const [first, second] = points;
  return first && second ? Math.hypot(second.x - first.x, second.y - first.y) : 0;
}

/** Moves `crop` with one or two touches going `from` → `to`. Two touches also scale it around their
 * midpoint like zooming the photo: spreading them shrinks the crop, pinching them grows it. The crop
 * keeps its aspect ratio and stays inside the image. */
export function pinchImageCrop(
  crop: ImageRegion,
  from: ReadonlyArray<ImagePoint>,
  to: ReadonlyArray<ImagePoint>,
  width: number,
  height: number,
): ImageRegion {
  const start = center(from);
  const end = center(to);
  // Fingers meeting grow the crop as far as it goes; a pinch that began with them together cannot scale.
  const ratio = spread(from) ? spread(from) / spread(to) : 1;
  const scale = Math.min(
    width / crop.width,
    height / crop.height,
    Math.max(2 / crop.width, 2 / crop.height, ratio),
  );
  const cropWidth = Math.round(crop.width * scale);
  const cropHeight = Math.round(crop.height * scale);
  return {
    x: Math.round(Math.max(0, Math.min(width - cropWidth, end.x + (crop.x - start.x) * scale))),
    y: Math.round(Math.max(0, Math.min(height - cropHeight, end.y + (crop.y - start.y) * scale))),
    width: cropWidth,
    height: cropHeight,
  };
}

/** The touches on the canvas during one gesture, keyed by touch or pointer id. The touch that started
 * the gesture drives it and others are ignored, except that a crop takes a second touch to pinch.
 * A touch joining or leaving a crop restarts it from the current crop, so the crop does not jump. */
export class ImageGestureTouches {
  /** Where the touch driving the gesture is. */
  point: ImagePoint;
  /** Whether the gesture is a tap so far: one touch that stayed within `slop` of its start. */
  tap = true;
  private crop: ImageRegion;
  private readonly gesture: ImageGesture;
  private readonly slop: number;
  private readonly touches = new Map<number | string, ImagePoint>();
  private pinch: { from: ImagePoint[]; crop: ImageRegion } | null = null;

  constructor(gesture: ImageGesture, id: number | string, slop: number) {
    this.gesture = gesture;
    this.slop = slop;
    this.point = gesture.start;
    this.crop = gesture.before.crop;
    this.touches.set(id, gesture.start);
  }

  has(id: number | string): boolean {
    return this.touches.has(id);
  }

  /** Returns whether the gesture follows the new touch. */
  down(id: number | string, at: ImagePoint): boolean {
    if (this.gesture.tool !== "crop" || this.touches.size > 1 || this.touches.has(id)) return false;
    // A tap shows the crop it started with, so the pinch starts from that one.
    if (this.tap) this.crop = this.gesture.before.crop;
    this.tap = false;
    this.touches.set(id, at);
    this.restart();
    return true;
  }

  /** Returns false for a touch the gesture ignores. */
  move(id: number | string, at: ImagePoint): boolean {
    if (!this.touches.has(id)) return false;
    this.touches.set(id, at);
    if (this.pinch) {
      const { gesture, pinch } = this;
      this.crop = pinchImageCrop(
        pinch.crop,
        pinch.from,
        [...this.touches.values()],
        gesture.width,
        gesture.height,
      );
      return true;
    }
    this.point = at;
    if (Math.hypot(at.x - this.gesture.start.x, at.y - this.gesture.start.y) > this.slop)
      this.tap = false;
    if (this.gesture.tool === "crop") this.crop = applyImageGesture(this.gesture, at, null).crop;
    return true;
  }

  /** Returns whether the gesture ended: its driving touch lifted or, for a crop, its last one. */
  up(id: number | string, at: ImagePoint): boolean {
    if (!this.move(id, at)) return false;
    this.touches.delete(id);
    if (this.touches.size) this.restart();
    return !this.touches.size;
  }

  /** The edits so far. A crop moves only once it stops being a tap. */
  edits(grid: MosaicGrid | null): ImageEdits {
    const { before } = this.gesture;
    if (this.gesture.tool !== "crop") return applyImageGesture(this.gesture, this.point, grid);
    return this.tap || sameRegion(this.crop, before.crop) ? before : { ...before, crop: this.crop };
  }

  private restart() {
    this.pinch = { from: [...this.touches.values()], crop: this.crop };
  }
}

export function imageSelection(
  start: ImagePoint,
  end: ImagePoint,
  bounds: ImageRegion,
): ImageRegion {
  const left = Math.max(bounds.x, Math.floor(Math.min(start.x, end.x)));
  const top = Math.max(bounds.y, Math.floor(Math.min(start.y, end.y)));
  const right = Math.min(bounds.x + bounds.width, Math.ceil(Math.max(start.x, end.x)));
  const bottom = Math.min(bounds.y + bounds.height, Math.ceil(Math.max(start.y, end.y)));
  return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

function xml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character]!,
  );
}

/** Path data for a freehand stroke, curving through segment midpoints so it renders without corners. */
export function imageDrawPath(points: ReadonlyArray<ImagePoint>): string {
  const [first, ...rest] = points;
  if (!first) return "";
  const last = rest.at(-1) ?? first;
  let path = `M${first.x} ${first.y}`;
  for (let i = 0; i < rest.length - 1; i++) {
    const control = rest[i]!;
    const next = rest[i + 1]!;
    path += ` Q${control.x} ${control.y} ${(control.x + next.x) / 2} ${(control.y + next.y) / 2}`;
  }
  return `${path} L${last.x} ${last.y}`;
}

export function imageMarkSvg(mark: ImageMark, imageWidth: number, imageHeight: number): string {
  if (mark.tool === "mosaic")
    return mark.cells
      .map(
        (cell) =>
          `<rect x="${cell.x}" y="${cell.y}" width="${cell.width}" height="${cell.height}" fill="${xml(cell.color)}"/>`,
      )
      .join("");
  const stroke = `stroke="${xml(mark.color)}" stroke-width="${imageMarkStrokeWidth(mark, imageWidth, imageHeight)}" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
  switch (mark.tool) {
    case "box":
      return `<rect x="${mark.region.x}" y="${mark.region.y}" width="${mark.region.width}" height="${mark.region.height}" ${stroke}/>`;
    case "circle":
      return `<ellipse cx="${mark.region.x + mark.region.width / 2}" cy="${mark.region.y + mark.region.height / 2}" rx="${mark.region.width / 2}" ry="${mark.region.height / 2}" ${stroke}/>`;
    case "draw":
      return `<path d="${imageDrawPath(mark.points)}" ${stroke}/>`;
    case "text":
      return `<text x="${mark.point.x}" y="${mark.point.y}" dominant-baseline="hanging" alignment-baseline="hanging" font-family="${imageTextFont.family}" font-size="${imageTextSize(imageWidth, imageHeight)}" font-weight="${imageTextFont.weight}" fill="${xml(mark.color)}">${xml(mark.text)}</text>`;
  }
}

export function annotatedImageSvg(
  source: string,
  width: number,
  height: number,
  edits: ImageEdits,
): string {
  const { crop, marks } = edits;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${crop.width}" height="${crop.height}" viewBox="${crop.x} ${crop.y} ${crop.width} ${crop.height}"><image x="0" y="0" width="${width}" height="${height}" href="${xml(source)}"/>${marks.map((mark) => imageMarkSvg(mark, width, height)).join("")}</svg>`;
}
