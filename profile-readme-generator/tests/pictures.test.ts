import assert from "node:assert/strict";
import { test } from "node:test";
import { loadProfile, loadSnapshot, type Snapshot } from "../src/model.ts";
import { outlineText } from "../src/outline.ts";
import { drawPictures, moreLabel, renderPictures, type Picture } from "../src/pictures.ts";
import { textWidth } from "../src/text.ts";

const profile = loadProfile();
const snapshot = loadSnapshot();
const pictures = drawPictures(profile, snapshot);

/** The same data seen some days from now, with a quiet stretch in between: the README redraws itself every day. */
function later(days: number): Snapshot {
  const counts = new Map(snapshot.contributions.days);
  const last = Date.parse([...counts.keys()].at(-1) as string) + days * 86_400_000;
  const dates = Array.from({ length: 367 }, (_, index) => new Date(last - (366 - index) * 86_400_000).toISOString());
  return { ...snapshot, fetchedAt: dates[366], contributions: { total: 100, days: dates.map((date) => [date.slice(0, 10), counts.get(date.slice(0, 10)) ?? 0]) } };
}

interface Box { left: number; right: number; top: number; bottom: number; name: string }

function textBoxes(svg: string): Box[] {
  return [...svg.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)" font-size="([\d.]+)" fill="[^"]+"( font-weight="600")?( text-anchor="end")?(?: letter-spacing="([-\d.]+)")?>([^<]*)</g)].map((match) => {
    const [x, y, size] = match.slice(1, 4).map(Number);
    const width = textWidth(match[7], size, match[4] ? 600 : 400, Number(match[6] ?? 0) / size);
    const left = match[5] ? x - width : x;
    return { left, right: left + width, top: y - size * 0.72, bottom: y, name: match[7] };
  });
}

function barBoxes(svg: string): Box[] {
  const skyline = /<g class="r"[^>]*>(.*?)<\/g>/.exec(svg)?.[1] ?? "";
  return [...skyline.matchAll(/x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g)].map((match) => {
    const [x, y, width, height] = match.slice(1).map(Number);
    return { left: x, right: x + width, top: y, bottom: y + height, name: "bar" };
  });
}

const touches = (one: Box, other: Box) => one.left < other.right && one.right > other.left && one.top < other.bottom && one.bottom > other.top;

function assertClear(picture: Picture, when: string): void {
  const svg = picture.render("light");
  const texts = textBoxes(svg);
  texts.forEach((one, index) => {
    for (const other of [...texts.slice(index + 1), ...barBoxes(svg)]) {
      assert.ok(!touches(one, other), `${when}: ${picture.mode} ${picture.key}: "${one.name}" touches "${other.name}"`);
    }
    assert.ok(one.bottom <= picture.height, `${when}: ${picture.mode} ${picture.key}: "${one.name}" is below the picture`);
  });
}

test("both sizes hold the same pictures in the same order", () => {
  const keys = (mode: string) => pictures.filter((item) => item.mode === mode).map((item) => item.key);
  assert.deepEqual(keys("wide"), keys("narrow").filter((key) => !key.endsWith("-about")), "only a phone keeps the description for the open fold");
  const more = profile.moreProjects?.length ?? 0;
  assert.equal(keys("wide").length, 2 + profile.upstreamExamples.length * 2 + 1 + profile.personalProjects.length + (more && more + 1) + 2);
});

test("the two halves of an upstream row fit together", () => {
  for (const left of pictures.filter((item) => item.key.endsWith("-repo"))) {
    const right = pictures.find((item) => item.mode === left.mode && item.key === left.key.replace("-repo", "-pr"));
    assert.ok(right && right.height === left.height && right.width === left.width, left.key);
  }
});

test("the title of a row that folds out stands beside GitHub's triangle, however long the description is", () => {
  for (const words of ["Short", "Two lines of words that say what this project does and for whom it does so", "Three lines ".repeat(14).trim()]) {
    const changed = structuredClone(profile);
    changed.personalProjects[0].description = words;
    for (const row of drawPictures(changed, snapshot).filter((item) => item.key === "project-01")) {
      const y = Number(/y="([\d.]+)" font-size="(?:22|18)"/.exec(row.render("light"))?.[1]);
      assert.equal(y - row.height / 2, row.mode === "wide" ? 3 : 2, `${row.mode}: ${words}`);
      assertClear(row, words);
    }
  }
});

test("the row for more projects counts them", () => {
  assert.deepEqual([1, 2, 5, 8].map(moreLabel), ["One more project", "Two more projects", "Five more projects", "Eight more projects"]);
});

test("finished pictures hold no text, font, script or outside address", () => {
  const files = outlineText(renderPictures(pictures));
  for (const [name, svg] of Object.entries(files)) {
    assert.doesNotMatch(svg, /<text|font-|<script|<foreignObject|<image|@import|url\((?!#)|NaN|Infinity|undefined/, name);
    assert.doesNotMatch(svg.replace('xmlns="http://www.w3.org/2000/svg"', ""), /https?:/, name);
    assert.equal(svg.includes("@keyframes"), name.endsWith("-motion.svg"), `${name}: motion belongs in the moving files only`);
  }
});

test("a picture fills the box it is given, so rows line up in Safari too", () => {
  for (const item of pictures) assert.match(item.render("light"), /^<svg [^>]*preserveAspectRatio="none"/, `${item.mode} ${item.key}`);
});

test("a moving picture is the still one plus its motion", () => {
  const plain = (svg: string) => svg.replace(/<style>.*?<\/style>/, "").replace(/ style="[^"]*"/g, "");
  for (const item of pictures.filter((candidate) => candidate.moves)) assert.equal(plain(item.render("dark", true)), plain(item.render("dark")), `${item.mode} ${item.key}`);
});

test("words never touch each other or a bar, today or on any later day of the year", () => {
  for (let days = 0; days <= 360; days += 5) {
    for (const picture of drawPictures(profile, later(days))) assertClear(picture, `in ${days} days`);
  }
});

test("a year from now everything can still be drawn", () => {
  outlineText(renderPictures(drawPictures(profile, later(200))));
  outlineText(renderPictures(drawPictures(profile, later(400))));
  const row = drawPictures(profile, later(400)).find((item) => item.key === "open-01-pr" && item.mode === "wide");
  assert.match(row?.render("light") ?? "", /merged 30 Jul 2026/, "a date outside the year on show needs its year");
});

test("longer words move things apart instead of overlapping", () => {
  const changed = structuredClone(profile);
  changed.identity.intro = `${profile.identity.intro} I also write about what broke, why it broke, and what it took to keep it from breaking again.`;
  changed.upstreamExamples[0].summary = "Cleans up after each failed server before it tries again";
  changed.personalProjects[0].title = "A considerably longer";
  changed.personalProjects[1].description += ", with a second sentence that needs a third line on a phone and on a desktop too";
  changed.personalProjects.push({ title: "A plain and longer row", description: "It has an arrow, which needs room too", note: "Source", url: "https://example.com" });
  changed.moreProjects = [{ title: "One", description: `${changed.personalProjects[1].description}, as every row has to` }];
  const languages = [{ name: "TypeScript", percentage: 94 }, { name: "JavaScript", percentage: 2 }, { name: "Objective-C++", percentage: 2 }, { name: "Other", percentage: 2 }];
  const drawn = drawPictures(changed, { ...snapshot, languages });
  for (const picture of drawn) assertClear(picture, "long words");
  outlineText(renderPictures(drawn));
});

test("text that cannot fit stops the build and says which", () => {
  const changed = structuredClone(profile);
  changed.upstreamExamples[0].summary = "This summary is much too long to stand on the single line that a desktop row has for it";
  assert.throws(() => outlineText(renderPictures(drawPictures(changed, snapshot))), /wide-light-open-01-pr\.svg: too long for its picture/);
  changed.upstreamExamples[0].summary = profile.upstreamExamples[0].summary;
  changed.personalProjects[1].note = "A note that is far too long";
  assert.throws(() => drawPictures(changed, snapshot), /^Error: CodexFold: "A note that is far too long" has no room beside the titles on a desktop/);
  changed.personalProjects[1].note = "Source";
  changed.upstreamExamples[0].summary = "修复重连";
  assert.throws(() => outlineText(renderPictures(drawPictures(changed, snapshot))), /has no letter for/);
});
