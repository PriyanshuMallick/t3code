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

export function imageMarkBounds(mark: ImageMark, width: number, height: number): ImageRegion {
  if ("region" in mark) return mark.region;
  if (mark.tool === "text") {
    const fontSize = Math.max(18, Math.min(width, height) / 25);
    return {
      ...mark.point,
      width: Array.from(mark.text).length * fontSize * 0.7,
      height: fontSize * 1.2,
    };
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
  radius = 0,
): number {
  for (let index = marks.length - 1; index >= 0; index--) {
    const mark = marks[index]!;
    if (mark.tool === "draw") {
      const distance =
        radius + (mark.strokeWidth ?? Math.max(2, Math.min(width, height) / 200)) / 2;
      if (
        mark.points.some(
          (end, i) => segmentDistance(point, mark.points[Math.max(0, i - 1)]!, end) <= distance,
        )
      )
        return index;
    } else {
      const region = imageMarkBounds(mark, width, height);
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
  eraser?: { point: ImagePoint; erased: Set<number> };
}

export function applyImageGesture(
  gesture: ImageGesture,
  end: ImagePoint,
  grid: MosaicGrid | null,
): ImageEdits {
  const { before, tool, color, strokeWidth, width, height } = gesture;
  const region = imageSelection(gesture.start, end, before.crop);
  if (tool === "select") {
    const mark = before.marks[gesture.selected];
    if (!mark) return before;
    const dx = end.x - gesture.start.x,
      dy = end.y - gesture.start.y;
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
      const shifted = { ...mark.region, x: mark.region.x + dx, y: mark.region.y + dy };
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
    const eraser = (gesture.eraser ??= { point: gesture.start, erased: new Set<number>() });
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
      const index = imageMarkAtPoint(before.marks, at, width, height, strokeWidth / 2);
      if (index >= 0) erased.add(index);
    }
    eraser.point = end;
    return erased.size
      ? { ...before, marks: before.marks.filter((_, index) => !erased.has(index)) }
      : before;
  }
  if (tool === "draw")
    return {
      ...before,
      marks: [...before.marks, { tool, color, strokeWidth, points: [...gesture.points, end] }],
    };
  if (region.width < 2 || region.height < 2) return before;
  if (tool === "crop") return { ...before, crop: region };
  if (tool === "mosaic")
    return grid
      ? { ...before, marks: [...before.marks, mosaicMark(region, grid, width, height)] }
      : before;
  return { ...before, marks: [...before.marks, { tool, color, strokeWidth, region }] };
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

export function imageMarkSvg(mark: ImageMark, imageWidth: number, imageHeight: number): string {
  if (mark.tool === "mosaic")
    return mark.cells
      .map(
        (cell) =>
          `<rect x="${cell.x}" y="${cell.y}" width="${cell.width}" height="${cell.height}" fill="${xml(cell.color)}"/>`,
      )
      .join("");
  const width =
    (mark.tool === "box" || mark.tool === "circle" || mark.tool === "draw"
      ? mark.strokeWidth
      : undefined) ?? Math.max(2, Math.min(imageWidth, imageHeight) / 200);
  const stroke = `stroke="${xml(mark.color)}" stroke-width="${width}" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
  switch (mark.tool) {
    case "box":
      return `<rect x="${mark.region.x}" y="${mark.region.y}" width="${mark.region.width}" height="${mark.region.height}" ${stroke}/>`;
    case "circle":
      return `<ellipse cx="${mark.region.x + mark.region.width / 2}" cy="${mark.region.y + mark.region.height / 2}" rx="${mark.region.width / 2}" ry="${mark.region.height / 2}" ${stroke}/>`;
    case "draw":
      return `<polyline points="${mark.points.map((point) => `${point.x},${point.y}`).join(" ")}" ${stroke}/>`;
    case "text":
      return `<text x="${mark.point.x}" y="${mark.point.y}" dominant-baseline="hanging" font-family="sans-serif" font-size="${Math.max(18, Math.min(imageWidth, imageHeight) / 25)}" font-weight="600" fill="${xml(mark.color)}" stroke="#111111" stroke-width="${width / 2}" paint-order="stroke">${xml(mark.text)}</text>`;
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
