import { describe, expect, it } from "vite-plus/test";
import { annotatedImageSvg, imageSelection } from "./imageAnnotation.js";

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
