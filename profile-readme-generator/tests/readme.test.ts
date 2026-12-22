import assert from "node:assert/strict";
import { test } from "node:test";
import { loadProfile, loadSnapshot } from "../src/model.ts";
import { drawPictures, renderPictures } from "../src/pictures.ts";
import { usedProjectPictures } from "../src/project-pictures.ts";
import { filesOnShow } from "../src/qa-files.ts";
import { BLANK_FILE, publishedAssets, renderReadme } from "../src/readme.ts";

const profile = loadProfile();
const snapshot = loadSnapshot();
const pictures = drawPictures(profile, snapshot);
const readme = renderReadme(profile, snapshot, pictures);
type Reader = { dark: boolean; phone: boolean; still: boolean; github?: "light" | "dark" };

/** What a browser picks for one <picture>: the first <source> whose condition holds, or the <img>. */
function choose(block: string, reader: Reader): string {
  const holds = (condition: string): boolean => {
    if (condition.startsWith("not all and ")) return !holds(condition.slice(12));
    if (condition.includes("prefers-color-scheme") && reader.github) return condition.includes(reader.github);   // GitHub's script, for a fixed theme
    const known = { "(prefers-color-scheme: dark)": reader.dark, "(max-width: 640px)": reader.phone, "(prefers-reduced-motion: reduce)": reader.still };
    assert.ok(condition in known, `unknown condition: ${condition}`);
    return known[condition as keyof typeof known];
  };
  const sources = [...block.matchAll(/<source media="([^"]+)" srcset="([^"]+)"( width="0" height="0")?>/g)];
  for (const [, , address, hidden] of sources) assert.equal(address.endsWith(BLANK_FILE), Boolean(hidden), "a blank has no size, a picture has its own");
  return sources.find(([, media]) => holds(media))?.[2] ?? /<img src="([^"]+)"/.exec(block)?.[1] ?? "";
}

test("every reader sees each picture once, in the version made for them", () => {
  const blocks = [...readme.matchAll(/<picture>(.*?)<\/picture>/g)].map((match) => match[1]);
  const everything = [...profile.personalProjects.keys(), "more" as const];
  for (const dark of [false, true]) for (const phone of [false, true]) for (const still of [false, true]) for (const github of [undefined, "light", "dark"] as const) {
    const theme = github ?? (dark ? "dark" : "light");
    assert.deepEqual(
      blocks.map((block) => choose(block, { dark, phone, still, github })).filter((address) => !address.endsWith(BLANK_FILE)),
      filesOnShow(profile, pictures, { mode: phone ? "narrow" : "wide", theme, still, open: everything }).map((file) => publishedAssets(profile) + file));
  }
});

test("the README uses every picture that is drawn, and no other", () => {
  const used = new Set([...readme.matchAll(/(?:src|srcset)="[^"]*\/([^"/]+)"/g)].map((match) => match[1]));
  assert.deepEqual([...used].sort(), [...Object.keys(renderPictures(pictures)), ...usedProjectPictures(profile), BLANK_FILE].sort());
});

test("each repository, pull request and public project keeps its own link", () => {
  assert.deepEqual([...readme.matchAll(/<a href="([^"]+)" (?:aria-label|title)="[^"]+">/g)].map((match) => match[1]), [
    profile.homepageUrl,
    ...profile.upstreamExamples.flatMap(({ repository, pr }) => [`https://github.com/${repository}`, `https://github.com/${repository}/pull/${pr}`]),
    ...[...profile.personalProjects, ...profile.moreProjects ?? []].flatMap(({ url }) => url ?? [])
  ]);
});

test("a project with a picture folds out, one at a time, and the picture is the link", () => {
  const folds = [...readme.matchAll(/<details name="project"><summary>(.*?)<\/summary>(.*?)<\/details>/gs)];
  assert.equal(folds.length, profile.personalProjects.filter((project) => project.picture).length);
  for (const [, row, inside] of folds) {
    assert.doesNotMatch(row, /<a /, "a link in the row would open the project instead of the fold");
    assert.match(inside, /<a href="[^"]+" title="[^"]+"><picture>/);
  }
  assert.doesNotMatch(readme, /\n\s*\n/, "a blank line would end the HTML and let Markdown read what follows");
});

test("without a picture a project is a plain row, and without more projects there is no row for them", () => {
  const changed = structuredClone(profile);
  delete changed.moreProjects;
  for (const project of changed.personalProjects) delete project.picture;
  const plain = renderReadme(changed, snapshot, drawPictures(changed, snapshot));
  assert.doesNotMatch(plain, /<details|\.webp/);
  for (const { url, title } of changed.personalProjects) assert.ok(plain.includes(`<a href="${url}" aria-label="${title}">`), title);
});

test("two halves of a row have nothing between them", () => {
  const rows = readme.trim().split("\n");
  const halves = rows.filter((row) => row.includes('width="50%"'));
  assert.equal(halves.length, profile.upstreamExamples.length);
  for (const row of halves) assert.doesNotMatch(row, />\s+</);
});

test("words appear only when a picture cannot", () => {
  assert.equal(readme.replace(/<[^>]+>/g, "").trim(), "");
  for (const [, alt] of readme.matchAll(/<img [^>]*alt="([^"]*)"/g)) assert.ok(alt.length > 2);
  assert.equal([...readme.matchAll(/<img /g)].length, [...readme.matchAll(/ alt="/g)].length);
});
