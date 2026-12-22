import fs from "node:fs";
import path from "node:path";
import { PROJECT_ROOT } from "./model.ts";

export type Weight = 400 | 600;

// How wide each letter of the two fonts is, for a font size of 1. Read once from assets/fonts/*.woff2.
const ADVANCES = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, "assets", "fonts", "advances.json"), "utf8")) as Record<Weight, Record<string, number>>;

export function textWidth(value: string, size: number, weight: Weight = 400, spacing = 0): number {
  return [...value].reduce((sum, letter) => sum + (ADVANCES[weight][letter] ?? 0.56) * size + spacing * size, 0);
}

export function wrapText(value: string, size: number, width: number, weight: Weight = 400, spacing = 0): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of value.split(" ")) {
    const longer = line ? `${line} ${word}` : word;
    if (line && textWidth(longer, size, weight, spacing) > width) {
      lines.push(line);
      line = word;
    } else {
      line = longer;
    }
  }
  return [...lines, line];
}

/** Wrap into as few lines as possible, then even out their lengths. */
export function balanceText(value: string, size: number, width: number): string[] {
  const count = wrapText(value, size, width).length;
  let narrowest = width;
  while (narrowest > 40 && wrapText(value, size, narrowest - 4).length === count) narrowest -= 4;
  return wrapText(value, size, narrowest);
}

/** Two decimals are finer than any screen shows. */
export const round = (value: number): number => Number(value.toFixed(2));

export const escapeText = (value: string): string => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
export const escapeAttribute = (value: string): string => escapeText(value).replaceAll('"', "&quot;");

export function shortCount(value: number): string {
  if (value < 1000) return String(value);
  return `${value >= 100_000 ? Math.round(value / 1000) : Number((value / 1000).toFixed(1))}k`;
}
