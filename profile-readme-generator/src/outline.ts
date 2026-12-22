import { spawnSync } from "node:child_process";
import path from "node:path";
import { PROJECT_ROOT } from "./model.ts";

/**
 * Turn the letters of many SVG files into drawn shapes, in one run. A picture with an embedded font can show its
 * shapes first and its words a moment later (seen in Safari); without a font it is complete the moment it is drawn.
 */
export function outlineText(files: Record<string, string>): Record<string, string> {
  const { status, stdout, stderr, error } = spawnSync("uv", [
    "run", "--no-project", "--with", "fonttools==4.69.1", "--with", "brotli==1.2.1", "--with", "uharfbuzz==0.57.0",
    "python", path.join(PROJECT_ROOT, "scripts", "outline-text.py")
  ], { input: JSON.stringify(files), encoding: "utf8", maxBuffer: 1 << 28 });
  if (error) throw new Error(`Could not start uv, which turns the letters into shapes: ${error.message}`);
  if (status !== 0) throw new Error(stderr.trim().split("\n").at(-1) || "Could not turn the letters into shapes");
  return JSON.parse(stdout) as Record<string, string>;
}
