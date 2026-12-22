import fs from "node:fs";
import path from "node:path";
import { PROJECT_ROOT, type MergedPullRequest, type Profile, type Snapshot } from "./model.ts";
import { balanceText, escapeText, round, shortCount, textWidth, wrapText, type Weight } from "./text.ts";
import { cutYear, dayMonth, fullDate, stroke, type Year } from "./year.ts";

/*
 * The README body is a stack of pictures, cut so that every repository, pull request and project keeps its own link.
 * One vertical stroke is a slice of the past year, everywhere: the name is drawn by daily contributions, each upstream
 * row carries the same year as a lane, and the chart stands on it. Blue is a day something was merged into someone
 * else's project; amber is the pull request being described. Pictures have no background of their own.
 */

export type Theme = "light" | "dark";
export type Mode = "wide" | "narrow";
export const THEMES: Theme[] = ["light", "dark"];
export const MODES: Mode[] = ["wide", "narrow"];

const COLORS = {
  light: { ink: "#0b1424", muted: "#59636e", blue: "#1f55e6", amber: "#e58a00", amberText: "#a85a00", idle: 0.17 },
  dark: { ink: "#f0f3f8", muted: "#9198a1", blue: "#5a8dff", amber: "#ffb02e", amberText: "#ffb02e", idle: 0.2 }
};
/** GitHub's README column is 846 px wide on a desktop and 308 px on a common phone. */
export const WIDTH = { wide: 846, narrow: 320 };
/** The right-hand column of the wide pictures starts here, which is also where the upstream rows are cut in two. */
const RIGHT = WIDTH.wide / 2;
const TIGHT = -0.02;

type TextOptions = { weight?: Weight; end?: boolean; spacing?: number };

class Pen {
  readonly color: (typeof COLORS)[Theme];
  readonly moving: boolean;

  constructor(theme: Theme, moving: boolean) {
    this.color = COLORS[theme];
    this.moving = moving;
  }

  text(value: string, x: number, y: number, size: number, fill: string, options: TextOptions = {}): string {
    const weight = options.weight === 600 ? ' font-weight="600"' : "";
    const anchor = options.end ? ' text-anchor="end"' : "";
    const spacing = options.spacing ? ` letter-spacing="${round(options.spacing * size)}"` : "";
    return `<text x="${round(x)}" y="${round(y)}" font-size="${size}" fill="${fill}"${weight}${anchor}${spacing}>${escapeText(value)}</text>`;
  }

  lines(values: string[], x: number, y: number, lineHeight: number, size: number, fill: string, options?: TextOptions): string {
    return values.map((value, index) => this.text(value, x, y + index * lineHeight, size, fill, options)).join("");
  }

  arrow(x: number, y: number, size: number, stroke: string): string {
    return `<path d="M${round(x)} ${round(y)}l${size} ${-size}M${round(x + size * 0.25)} ${round(y - size)}h${round(size * 0.75)}v${round(size * 0.75)}" fill="none" stroke="${stroke}" stroke-width="1.4"/>`;
  }

  /** The strokes of a year in which nothing happened here. */
  idle(year: Year, y: number, height: number, from = 0, to = year.strokes): string {
    const strokes = Array.from({ length: to - from }, (_, index) => stroke(year, from + index, year.pitch * 0.24, y, height)).join("");
    return `<g fill="${this.color.ink}" opacity="${this.color.idle}">${strokes}</g>`;
  }
}

export interface Picture {
  key: string;
  mode: Mode;
  width: number;
  height: number;
  /** Moving pictures also exist as a still one, for people who ask for less motion. */
  moves: boolean;
  render(theme: Theme, moving?: boolean): string;
}

export function pictureFile(picture: Pick<Picture, "key" | "mode">, theme: Theme, moving = false): string {
  return `${picture.mode}-${theme}-${picture.key}${moving ? "-motion" : ""}.svg`;
}

export const rowKey = (kind: "open" | "project", index: number): string => `${kind}-${String(index + 1).padStart(2, "0")}`;
/** The description under a project that folded out on a phone. */
export const aboutKey = (index: number): string => `${rowKey("project", index)}-about`;

function picture(key: string, mode: Mode, height: number, draw: (pen: Pen) => string, options: { from?: number; width?: number; motion?: string } = {}): Picture {
  const { from = 0, width = WIDTH[mode], motion } = options;
  const rounded = Math.round(height);
  return {
    key, mode, width, height: rounded, moves: motion !== undefined,
    render: (theme, moving = false) =>
      // Safari rounds the height of an <img> down to a whole pixel. Without "none" it would shrink the drawing to fit and
      // centre it, so that rows no longer line up with each other.
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${from} 0 ${width} ${rounded}" width="${width}" height="${rounded}" preserveAspectRatio="none">`
      + `<style>${moving ? motion ?? "" : ""}</style>${draw(new Pen(theme, moving))}</svg>`
  };
}

/** Month names under an axis; every other one on a phone, and none that would be cut off at the end. */
function monthLabels(pen: Pen, year: Year, mode: Mode, y: number): string {
  return year.months
    .filter((_, index) => mode === "wide" || index % 2 === 0)
    .filter((month) => month.x < year.width - 24)
    .map((month) => pen.text(month.name, month.x, y, 13.5, pen.color.muted)).join("");
}

// ---- The name, drawn by the year -------------------------------------------------------------------------------------

const LETTERS = [...fs.readFileSync(path.join(PROJECT_ROOT, "assets", "wordmark.svg"), "utf8").matchAll(/<path d="([^"]+)"/g)].map((match) => match[1]);
const FULL_STOP = LETTERS.pop() as string;
const WORDMARK = { width: 2990, height: 740, left: -14, baseline: 725 };

// Each stroke grows to its weight, then a wave passes through the name three times and it comes to rest.
const NAME_MOTION = ".s rect{transform-box:fill-box;transform-origin:50% 50%;animation:in 1.1s cubic-bezier(.2,.7,.2,1) backwards,pass 9s 3.4s cubic-bezier(.45,0,.35,1) 3}"
  + "@keyframes in{from{transform:scaleX(.12)}}@keyframes pass{0%,20%,to{transform:none}9%{transform:scaleX(var(--f))}}"
  + "@media(prefers-reduced-motion:reduce){.s rect{animation:none}}";

function header(snapshot: Snapshot, year: Year, mode: Mode): Picture {
  const wide = mode === "wide";
  const scale = year.width / WORDMARK.width;
  const nameHeight = WORDMARK.height * scale;
  const monthsY = nameHeight + (wide ? 27 : 23);
  const place = `translate(${round(WORDMARK.left * scale)} ${round(WORDMARK.baseline * scale)}) scale(${Number(scale.toFixed(5))})`;
  const sentences = [`Drawn by a year of ${snapshot.contributions.total.toLocaleString("en-US")} contributions.`, "Blue: merged into someone else’s project."];
  const says = wide ? [sentences.join(" ")] : sentences;
  const saysY = monthsY + (wide ? 31 : 27);
  return picture("header", mode, saysY + (says.length - 1) * 20 + (wide ? 14 : 12), (pen) => {
    const strokes = year.weights.map((weight, index) => {
      const fill = year.merged.has(index) ? ` fill="${pen.color.blue}"` : "";
      const along = index / year.strokes;
      const motion = pen.moving ? ` style="--f:${round(1.04 / weight)};animation-delay:${round(along * 1.5)}s,${round(3.4 + along * 1.9)}s"` : "";
      return stroke(year, index, weight * year.pitch, 0, nameHeight + 4, fill + motion);
    }).join("");
    return `<defs><clipPath id="n">${LETTERS.map((letter) => `<path transform="${place}" d="${letter}"/>`).join("")}</clipPath></defs>`
      + `<g clip-path="url(#n)"><g class="s" fill="${pen.color.ink}">${strokes}</g></g>`
      + `<path transform="${place}" d="${FULL_STOP}" fill="${pen.color.amber}"/>`
      + monthLabels(pen, year, mode, monthsY)
      + pen.lines(says, 0, saysY, 20, 14, pen.color.muted);
  }, { motion: NAME_MOTION });
}

// ---- What I do, then the upstream total ------------------------------------------------------------------------------

const NUMBER_WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];

function overview(profile: Profile, snapshot: Snapshot, mode: Mode): Picture {
  const merges = snapshot.mergedPullRequests;
  const projects = new Set(merges.map((item) => item.repository)).size;
  const popular = merges.filter((item) => item.stars >= 1000).length;
  const shown = profile.upstreamExamples.length;
  const total = `${merges.length} pull requests merged into ${projects} projects outside my own`;
  const says = [`${popular} of them in projects with over 1,000 stars.`, `${NUMBER_WORDS[shown]} ${shown === 1 ? "is" : "are"} below, in amber.`];

  if (mode === "wide") {
    const statement = wrapText(profile.identity.intro, 28, 390, 400, TIGHT);
    const headline = wrapText(total, 28, 400, 400, TIGHT);
    const top = Math.max(276, 58 + (statement.length - 1) * 37 + 90);
    const height = Math.max(top + (headline.length - 1) * 37 + 43, top - 8 + (says.length - 1) * 23 + 42);
    return picture("overview", mode, height, (pen) => {
      const { ink, muted } = pen.color;
      return pen.lines(statement, 0, 58, 37, 28, ink, { spacing: TIGHT })
        + profile.workstreams.map((item, index) =>
          pen.text(item.label, RIGHT, 50 + index * 56, 16, ink, { weight: 600, spacing: -0.01 })
          + pen.text(item.detail, RIGHT, 72 + index * 56, 15, muted)).join("")
        + pen.lines(headline, 0, top, 37, 28, ink, { spacing: TIGHT })
        + pen.lines(says, RIGHT, top - 8, 23, 15, muted);
    });
  }

  // On a phone everything is one column, each block placed after the one before.
  const flow: Array<{ value: string; y: number; size: number; tone: "ink" | "muted"; options?: TextOptions }> = [];
  let y = 0;
  const add = (values: string[], gap: number, lineHeight: number, size: number, tone: "ink" | "muted", options?: TextOptions) => {
    y += gap;
    values.forEach((value, index) => flow.push({ value, y: y + index * lineHeight, size, tone, options }));
    y += (values.length - 1) * lineHeight;
  };
  add(wrapText(profile.identity.intro, 23, 316, 400, TIGHT), 44, 30, 23, "ink", { spacing: TIGHT });
  profile.workstreams.forEach((item, index) => {
    add([item.label], index ? 30 : 42, 0, 15.5, "ink", { weight: 600, spacing: -0.01 });
    add(balanceText(item.detail, 14, 316), 21, 19, 14, "muted");
  });
  add(wrapText(total, 23, 316, 400, TIGHT), 66, 30, 23, "ink", { spacing: TIGHT });
  add(says, 32, 20, 14, "muted");
  return picture("overview", mode, y + 34, (pen) =>
    flow.map((item) => pen.text(item.value, 0, item.y, item.size, pen.color[item.tone], item.options)).join(""));
}

// ---- Upstream rows: the repository on the left half, the pull request on the right half, one lane under both ----------

function upstreamRow(example: Profile["upstreamExamples"][number], index: number, snapshot: Snapshot, year: Year, mode: Mode): Picture[] {
  const wide = mode === "wide";
  const merges = snapshot.mergedPullRequests.filter((item) => item.repository.toLowerCase() === example.repository.toLowerCase());
  const described = merges.find((item) => item.number === example.pr) as MergedPullRequest;
  const [owner, name] = example.repository.split("/");
  const half = year.width / 2;
  const summary = wrapText(example.summary, 13.5, 150);
  const laneY = wide ? 57 : Math.max(88, 17 + summary.length * 18 + 17);
  const laneHeight = wide ? 14 : 12;
  const height = laneY + (wide ? 27 : 34);
  const number = `#${example.pr}`;
  const counts = `${shortCount(described.stars)} stars, ${merges.length} merged`;
  const spacing = -0.012;

  const target = year.at(described.mergedAt);
  const others = [...new Set(merges.map((item) => year.at(item.mergedAt)))].filter((at) => at !== target);
  const lane = (pen: Pen, from: number, to: number) => pen.idle(year, laneY, laneHeight, from, to)
    + `<g fill="${pen.color.blue}">${others.filter((at) => at >= from && at < to).map((at) => stroke(year, at, year.pitch * 0.8, laneY, laneHeight)).join("")}</g>`
    + (target >= from && target < to ? stroke(year, target, year.pitch * 0.8, laneY - 5, laneHeight + 10, ` fill="${pen.color.amber}"`) : "");
  const mergedOn = target < 0 ? fullDate(described.mergedAt) : dayMonth(described.mergedAt);

  return [
    picture(`${rowKey("open", index)}-repo`, mode, height, (pen) => {
      if (!wide) {
        return pen.text(owner, 0, 17, 13.5, pen.color.muted) + pen.text(name, 0, 37, 15, pen.color.ink, { weight: 600, spacing: TIGHT })
          + pen.text(counts, 0, 57, 13.5, pen.color.muted) + lane(pen, 0, year.strokes / 2);
      }
      const nameX = textWidth(`${owner}/`, 18, 400, spacing);
      return pen.text(`${owner}/`, 0, 22, 18, pen.color.muted, { spacing }) + pen.text(name, nameX, 22, 18, pen.color.ink, { weight: 600, spacing })
        + pen.arrow(nameX + textWidth(name, 18, 600, spacing) + 8, 21, 8, pen.color.muted)
        + pen.text(counts, 0, 44, 14, pen.color.muted) + lane(pen, 0, year.strokes / 2);
    }, { width: half }),
    picture(`${rowKey("open", index)}-pr`, mode, height, (pen) => {
      const rest = lane(pen, year.strokes / 2, year.strokes);
      if (!wide) {
        const numberY = 17 + summary.length * 18 + 2;
        return pen.lines(summary, half + 6, 17, 18, 13.5, pen.color.ink) + pen.text(number, half + 6, numberY, 13.5, pen.color.amberText, { weight: 600 })
          + pen.arrow(half + 6 + textWidth(number, 13.5, 600) + 5, numberY - 1, 7, pen.color.amberText) + rest;
      }
      const numberEnd = RIGHT + textWidth(number, 14, 600);
      return pen.text(example.summary, RIGHT, 22, 16, pen.color.ink, { spacing: -0.008 }) + pen.text(number, RIGHT, 44, 14, pen.color.amberText, { weight: 600 })
        + pen.arrow(numberEnd + 5, 43, 7, pen.color.amberText) + pen.text(`merged ${mergedOn}`, numberEnd + 22, 44, 14, pen.color.muted) + rest;
    }, { from: half, width: half })
  ];
}

// ---- My own projects -------------------------------------------------------------------------------------------------

/**
 * What GitHub's triangle takes from a row that folds out: 14.8 px in Chrome and Safari, 12.3 in Firefox. The row is drawn
 * from there on, so its columns stay in line with the rows around it.
 */
const TRIANGLE = 15;
/**
 * The triangle keeps its size when the column gets narrower, down to 398 px beside GitHub's sidebar and 238 px on a small
 * phone. The row leaves this much free at its right edge, or it would fall onto a line below the triangle there.
 */
const SPARE = { wide: 21, narrow: 8 };
const besideTriangle = (mode: Mode) => ({ from: TRIANGLE, width: WIDTH[mode] - TRIANGLE - SPARE[mode] });
/** Where the notes of all projects end on a phone. */
const NOTE_END = WIDTH.narrow - SPARE.narrow;

/** All rows in order: first the ones on show, then the ones behind "more". Only a project on show folds out. */
const projectRows = (profile: Profile) => [
  ...profile.personalProjects.map((project) => ({ project, folds: project.picture !== undefined })),
  ...(profile.moreProjects ?? []).map((project) => ({ project, folds: false }))
];

function projectRow(rows: ReturnType<typeof projectRows>, index: number, mode: Mode): Picture[] {
  const { project, folds } = rows[index];
  const wide = mode === "wide";
  const size = wide ? 22 : 18;
  const titleEnd = (row: (typeof rows)[number]) => (row.folds ? TRIANGLE : 0) + textWidth(row.project.title, size, 600, TIGHT);
  const clear = (row: (typeof rows)[number]) => titleEnd(row) + (row.folds ? 0 : wide ? 18 : 15) + (wide ? 16 : 8);
  const note = project.note ?? "";
  // On a desktop the notes stand in one column, clear of the longest title and its arrow; on a phone they end at the edge.
  const noteStart = wide ? Math.max(210, ...rows.map(clear)) : NOTE_END - textWidth(note, 13.5);
  if (note && (wide ? noteStart + textWidth(note, 14) > RIGHT - 8 : noteStart < clear(rows[index]))) {
    throw new Error(`${project.title}: "${note}" has no room beside the titles on a ${wide ? "desktop" : "phone"}, please shorten it or the longest title`);
  }
  const lines = balanceText(project.description, wide ? 15 : 14, wide ? 400 : 316);
  const key = rowKey("project", index);

  if (folds) {
    // GitHub sets the middle of the row beside its triangle, so the title stands in the middle whatever is next to it.
    const height = wide ? Math.max(46, 26 + (lines.length - 1) * 20) : 28;
    const titleY = height / 2 + (wide ? 3 : 2);
    const row = picture(key, mode, height, (pen) => {
      const { ink, muted } = pen.color;
      return pen.text(project.title, TRIANGLE, titleY, size, ink, { weight: 600, spacing: TIGHT })
        + (note && (wide ? pen.text(note, noteStart, titleY, 14, muted) : pen.text(note, NOTE_END, titleY, 13.5, muted, { end: true })))
        + (wide ? pen.lines(lines, RIGHT, titleY - (lines.length - 1) * 10, 20, 15, ink) : "");
    }, besideTriangle(mode));
    // A phone has no room for the description in the row; there it opens with the picture.
    return wide ? [row] : [row, picture(aboutKey(index), mode, 33 + (lines.length - 1) * 19, (pen) => pen.lines(lines, 0, 16, 19, 14, pen.color.muted))];
  }

  const height = wide ? Math.max(56, 20 + (lines.length - 1) * 20 + 16) : Math.max(86, 42 + (lines.length - 1) * 19 + 25);
  return [picture(key, mode, height, (pen) => {
    const { ink, muted } = pen.color;
    const title = pen.text(project.title, 0, wide ? 30 : 20, size, project.url ? ink : muted, { weight: 600, spacing: TIGHT });
    if (!wide) {
      return title + (project.url ? pen.arrow(titleEnd(rows[index]) + 7, 18, 8, muted) : "")
        + (note && pen.text(note, NOTE_END, 20, 13.5, muted, { end: true })) + pen.lines(lines, 0, 42, 19, 14, muted);
    }
    return title + (project.url ? pen.arrow(titleEnd(rows[index]) + 9, 28, 9, muted) : "")
      + (note && pen.text(note, noteStart, 30, 14, muted)) + pen.lines(lines, RIGHT, lines.length > 1 ? 20 : 30, 20, 15, ink);
  })];
}

/** "Five more projects" */
export function moreLabel(count: number): string {
  return `${NUMBER_WORDS[count]} more project${count === 1 ? "" : "s"}`;
}

// ---- Every upstream merge, as tall as its project is popular; then the languages, one stroke per cent ------------------

const CHART_MOTION = ".r rect{transform-box:fill-box;transform-origin:50% 100%;animation:up .9s cubic-bezier(.2,.8,.2,1) backwards}"
  + "@keyframes up{from{transform:scaleY(.05)}}@media(prefers-reduced-motion:reduce){.r rect{animation:none}}";
/** Stroke weights for the four language groups, largest first. */
const LANGUAGE_WEIGHTS = [0.82, 0.56, 0.36, 0.16];

function metrics(snapshot: Snapshot, year: Year, mode: Mode): Picture {
  const wide = mode === "wide";
  const tall = wide ? 204 : 168;
  const foot = 12;
  const labelSize = wide ? 13.5 : 13;
  /** The corner the title stands in; bars and labels stay out of it. */
  const title = { right: wide ? 310 : 300, bottom: wide ? 125 : 96 };

  // One bar per stroke: the most popular project merged into on those days.
  const best = new Map<number, MergedPullRequest>();
  for (const item of snapshot.mergedPullRequests) {
    const at = year.at(item.mergedAt);
    if (at >= 0 && at < year.strokes && (best.get(at)?.stars ?? -1) < item.stars) best.set(at, item);
  }
  const mostStars = Math.max(1, ...[...best.values()].map((item) => item.stars));
  const barHeight = (stars: number) => Math.max(foot, tall * Math.sqrt(stars / mostStars));
  const bars = [...best].map(([at, item]) => ({ at, x: at * year.pitch, height: barHeight(item.stars), item }));
  // The year moves left day by day. Once tall bars reach the title, the whole chart moves down below it.
  const base = Math.max(wide ? 262 : 282, ...bars.filter((bar) => bar.x < title.right).map((bar) => title.bottom + bar.height));

  // Name the tallest bars wherever there is clear space beside them.
  const labels: Array<{ repository: string; name: string; count: string; x: number; y: number; end: boolean; left: number; right: number }> = [];
  for (const bar of bars.toSorted((left, right) => right.item.stars - left.item.stars)) {
    if (labels.length >= (wide ? 5 : 3) || bar.height < tall * 0.4) break;
    const { repository } = bar.item;
    if (labels.some((label) => label.repository === repository)) continue;
    const count = ` ${shortCount(bar.item.stars)}`;
    const y = base - bar.height + labelSize * 0.78;
    const places: Array<[end: boolean, name: string]> = [[false, repository], [true, repository], [false, repository.split("/")[1]]];
    for (const [end, name] of places) {
      const width = textWidth(name + count, labelSize) + 6;
      const left = end ? bar.x - width - 1 : bar.x + year.pitch + 2;
      const right = left + width;
      const outside = left < 0 || right > year.width || (left < title.right && y - labelSize < title.bottom - 10);
      const onBar = bars.some((other) => other !== bar && other.x + year.pitch > left && other.x < right && base - other.height < y + 5);
      const onLabel = labels.some((other) => other.left < right && other.right > left && Math.abs(other.y - y) < labelSize * 1.25);
      if (outside || onBar || onLabel) continue;
      labels.push({ repository, name, count: count.trim(), x: end ? right - 3 : left + 3, y, end, left, right });
      break;
    }
  }

  const languagesY = base + (wide ? 92 : 88);
  const percent = year.width / 100;
  const shares = snapshot.languages.map((language) => Math.round(language.percentage));
  shares[shares.length - 1] = 100 - shares.slice(0, -1).reduce((sum, share) => sum + share, 0);
  const starts = shares.map((_, index) => shares.slice(0, index).reduce((sum, share) => sum + share, 0));
  // A name starts where its strokes start, unless that would touch the name before it or leave the picture.
  const nameX = starts.map((start) => start * percent);
  const nameWidth = snapshot.languages.map((language) => textWidth(language.name, 14, 600));
  for (let index = 1; index < nameX.length; index += 1) nameX[index] = Math.max(nameX[index], nameX[index - 1] + nameWidth[index - 1] + 14);
  for (let index = nameX.length - 1; index >= 0; index -= 1) {
    nameX[index] = Math.min(nameX[index], (index + 1 < nameX.length ? nameX[index + 1] - 14 : year.width) - nameWidth[index]);
  }

  return picture("metrics", mode, languagesY + (wide ? 76 : 86), (pen) => {
    const { ink, muted, blue } = pen.color;
    const skyline = bars.toSorted((left, right) => left.at - right.at).map((bar) =>
      stroke(year, bar.at, year.pitch * 0.72, base - bar.height, bar.height, pen.moving ? ` style="animation-delay:${round(bar.at / year.strokes * 1.6)}s"` : "")).join("");
    const named = labels.map((label) => label.end
      ? pen.text(label.name, label.x - textWidth(`${label.name} ${label.count}`, labelSize), label.y, labelSize, ink) + pen.text(label.count, label.x, label.y, labelSize, muted, { end: true })
      : pen.text(label.name, label.x, label.y, labelSize, ink) + pen.text(label.count, label.x + textWidth(`${label.name} `, labelSize) + 1, label.y, labelSize, muted)).join("");
    const languageStrokes = shares.map((share, index) => Array.from({ length: share }, (_, step) => {
      const width = percent * LANGUAGE_WEIGHTS[index];
      return `<rect x="${round((starts[index] + step) * percent + (percent - width) / 2)}" y="${languagesY}" width="${round(width)}" height="20"/>`;
    }).join("")).join("");
    const languageNames = snapshot.languages.map(({ name }, index) => {
      const share = `${shares[index]}%`;
      if (wide) return pen.text(name, nameX[index], languagesY + 43, 14, ink, { weight: 600 }) + pen.text(share, nameX[index], languagesY + 62, 14, muted);
      const [x, y] = [(index % 2) * 160, languagesY + 46 + (index >> 1) * 24];
      return pen.text(name, x, y, 14, ink, { weight: 600 }) + pen.text(share, x + textWidth(name, 14, 600) + 7, y, 14, muted);
    }).join("");
    return pen.lines(["The past year’s merges:", "more stars, taller stroke"], 0, wide ? 66 : 48, wide ? 37 : 30, wide ? 28 : 23, ink, { spacing: TIGHT })
      + pen.idle(year, base - foot, foot) + `<g class="r" fill="${blue}">${skyline}</g>` + named + monthLabels(pen, year, mode, base + 21)
      + pen.text("What I write my own code in", 0, languagesY - 20, wide ? 16 : 15.5, ink, { weight: 600, spacing: -0.01 })
      + `<g fill="${ink}">${languageStrokes}</g>` + languageNames;
  }, { motion: CHART_MOTION });
}

// ---- All of them, in reading order -----------------------------------------------------------------------------------

export const footerText = (snapshot: Snapshot): string => `Drawn from public GitHub data on ${fullDate(snapshot.fetchedAt)}`;

export function drawPictures(profile: Profile, snapshot: Snapshot): Picture[] {
  return MODES.flatMap((mode) => {
    const wide = mode === "wide";
    const year = wide ? cutYear(snapshot, WIDTH.wide, 182, 2) : cutYear(snapshot, WIDTH.narrow, 92, 4);
    const projects = projectRows(profile);
    const more = profile.moreProjects?.length ?? 0;
    const shown = projects.length - more;
    return [
      header(snapshot, year, mode),
      overview(profile, snapshot, mode),
      ...profile.upstreamExamples.flatMap((example, index) => upstreamRow(example, index, snapshot, year, mode)),
      picture("projects-heading", mode, wide ? 92 : 76, (pen) => pen.text("Projects of my own", 0, wide ? 64 : 50, wide ? 28 : 23, pen.color.ink, { spacing: TIGHT })),
      ...projects.slice(0, shown).flatMap((_, index) => projectRow(projects, index, mode)),
      ...(more ? [picture("projects-more", mode, 44, (pen) => pen.text(moreLabel(more), TRIANGLE, 22, wide ? 15 : 14, pen.color.muted), besideTriangle(mode))] : []),
      ...projects.slice(shown).flatMap((_, index) => projectRow(projects, shown + index, mode)),
      metrics(snapshot, year, mode),
      picture("footer", mode, wide ? 56 : 48, (pen) => pen.text(footerText(snapshot), 0, wide ? 34 : 28, 13.5, pen.color.muted))
    ];
  });
}

/** Every file the README can show, before its letters are turned into shapes. */
export function renderPictures(pictures: Picture[]): Record<string, string> {
  return Object.fromEntries(pictures.flatMap((item) => THEMES.flatMap((theme) =>
    (item.moves ? [false, true] : [false]).map((moving) => [pictureFile(item, theme, moving), item.render(theme, moving)]))));
}
