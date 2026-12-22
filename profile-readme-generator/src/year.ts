import type { Snapshot } from "./model.ts";
import { round } from "./text.ts";

const DAY = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const dayMonth = (date: string): string => `${new Date(date).getUTCDate()} ${MONTHS[new Date(date).getUTCMonth()]}`;
export const fullDate = (date: string): string => `${dayMonth(date)} ${new Date(date).getUTCFullYear()}`;

/** The past year cut into equal strokes. Every picture that shows time uses this one axis. */
export interface Year {
  width: number;
  strokes: number;
  pitch: number;
  /** How heavy each stroke is, from 0 to 1 of the pitch: the busier those days, the heavier. */
  weights: number[];
  /** Strokes in which something was merged into someone else's project. */
  merged: Set<number>;
  months: Array<{ x: number; name: string }>;
  /** The stroke a date falls on; negative once it is more than a year ago. */
  at(date: string): number;
}

export function cutYear(snapshot: Snapshot, width: number, strokes: number, daysPerStroke: number): Year {
  const counts = new Map(snapshot.contributions.days);
  const last = Date.parse([...counts.keys()].at(-1) as string);
  const start = last - (strokes * daysPerStroke - 1) * DAY;
  const pitch = width / strokes;
  const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
  const at = (date: string) => Math.floor((Date.parse(date.slice(0, 10)) - start) / DAY / daysPerStroke);

  const load = Array.from({ length: strokes }, (_, stroke) => {
    let sum = 0;
    for (let day = 0; day < daysPerStroke; day += 1) sum += counts.get(isoDay(start + (stroke * daysPerStroke + day) * DAY)) ?? 0;
    return sum;
  });
  // A few very busy days must not make all the others look idle, so full weight starts at the 93rd percentile.
  const full = Math.max(1, load.toSorted((left, right) => left - right)[Math.floor(strokes * 0.93)]);

  const months: Year["months"] = [];
  for (let time = start; time <= last; time += DAY) {
    if (new Date(time).getUTCDate() === 1) months.push({ x: (time - start) / DAY / daysPerStroke * pitch, name: MONTHS[new Date(time).getUTCMonth()] });
  }
  return {
    width, strokes, pitch, months, at,
    weights: load.map((count) => 0.24 + 0.7 * Math.min(1, count / full) ** 0.6),
    merged: new Set(snapshot.mergedPullRequests.map((item) => at(item.mergedAt)))
  };
}

export function stroke(year: Year, index: number, width: number, y: number, height: number, extra = ""): string {
  return `<rect x="${round(index * year.pitch + (year.pitch - width) / 2)}" y="${round(y)}" width="${round(width)}" height="${round(height)}"${extra}/>`;
}
