export type AnnotationTool = "crop" | "box" | "circle" | "draw" | "text";
export interface ImagePoint {
  x: number;
  y: number;
}
export interface ImageRegion extends ImagePoint {
  width: number;
  height: number;
}
export type ImageMark =
  | { tool: "box" | "circle"; color: string; region: ImageRegion }
  | { tool: "draw"; color: string; points: ImagePoint[] }
  | { tool: "text"; color: string; point: ImagePoint; text: string };
export interface ImageEdits {
  crop: ImageRegion;
  marks: ImageMark[];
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
  const width = Math.max(2, Math.min(imageWidth, imageHeight) / 200);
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
