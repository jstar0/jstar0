import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { README_FILE } from "./cli.ts";
import { GENERATED_DIR, loadProfile, loadSnapshot, PROJECT_ROOT } from "./model.ts";
import { drawPictures, pictureFile, THEMES, type Mode, type Theme } from "./pictures.ts";
import { filesOnShow, type Reading } from "./qa-files.ts";
import { publishedAssets } from "./readme.ts";

/*
 * Looks at the generated README in a real browser, inside a column with GitHub's measurements.
 * Set CHROME_PATH to use an installed Chrome instead of the one Playwright downloads.
 */

const profile = loadProfile();
const pictures = drawPictures(profile, loadSnapshot());
/** How wide GitHub's README column is in a window of this width. From 768 px a sidebar stands beside it. */
const COLUMNS = { 320: 238, 390: 308, 640: 558, 641: 559, 768: 398, 1280: 846 };
/** Closed, then each fold on its own. Opening a project closes the one before; "more" is separate and leaves it open. */
const FOLDS: Array<number | "more"> = [
  ...profile.personalProjects.flatMap((project, index) => project.picture ? [index] : []),
  ...(profile.moreProjects?.length ? ["more" as const] : [])
];
const TYPES: Record<string, string> = { ".svg": "image/svg+xml", ".webp": "image/webp", ".avif": "image/avif" };
const OUTPUT = path.join(PROJECT_ROOT, "qa", "output");
const readme = fs.readFileSync(path.join(GENERATED_DIR, README_FILE), "utf8").replaceAll(publishedAssets(profile), "/");
const page = (column: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>
:root{color-scheme:light dark}body{margin:0;background:light-dark(#fff,#0d1117);font:16px/1.5 -apple-system,sans-serif}
main{width:${Number(column)}px;margin:24px auto;font-size:14px}details{margin-bottom:16px}img{max-width:100%;box-sizing:content-box}</style><main>${readme}</main>`;

const server = http.createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url ?? "/", "http://localhost");
  const name = path.basename(pathname);
  const file = path.join(GENERATED_DIR, name);
  if (name === "page") response.writeHead(200, { "Content-Type": "text/html" }).end(page(searchParams.get("column") ?? "846"));
  else if (TYPES[path.extname(name)] && fs.existsSync(file)) response.writeHead(200, { "Content-Type": TYPES[path.extname(name)] }).end(fs.readFileSync(file));
  else response.writeHead(404).end();
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

interface View { width: keyof typeof COLUMNS; theme: Theme; still: boolean; fixed: boolean }

/** `fixed`: the reader chose this theme on GitHub while their system uses the other one. */
async function checkReadme(browser: Browser, { width, theme, still, fixed }: View): Promise<void> {
  const plain = !fixed;                                                  // both kinds of screen get their turn
  const system = fixed ? THEMES.find((other) => other !== theme) as Theme : theme;
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: plain ? 1 : 2, colorScheme: system, reducedMotion: still ? "reduce" : "no-preference" });
  const tab = await context.newPage();
  const label = `${width}px ${theme}${still ? " less motion" : ""}${fixed ? " fixed on GitHub" : ""}`;
  await tab.goto(`${origin}/page?column=${COLUMNS[width]}`, { waitUntil: "load" });
  if (fixed) {
    // What GitHub's <themed-picture> does: replace the whole condition of every source that names a colour scheme.
    await tab.evaluate(async (wanted) => {
      for (const source of document.querySelectorAll<HTMLSourceElement>('source[media*="prefers-color-scheme"]')) {
        source.media = source.media.includes(wanted) ? "(prefers-color-scheme: light),(prefers-color-scheme: dark)" : "not all";
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
      await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)));
    }, theme);
  }
  const mode: Mode = width <= 640 ? "narrow" : "wide";
  const screenshot = (name: string) => tab.screenshot({ path: path.join(OUTPUT, `${mode}-${width}-${theme}${name}.png`), fullPage: true });
  const reading: Reading = { mode, theme, still, plain, open: [] };
  checkRows(await tab.evaluate(readPage), reading, label);
  if (still && !fixed) await screenshot("");

  for (const [at, fold] of FOLDS.entries()) {
    // Click whatever lies in the middle of the row, as a reader would.
    await tab.evaluate(async (index) => {
      const row = [...document.querySelectorAll("summary")][index];
      row.scrollIntoView({ block: "center" });
      const { left, top, width: across, height } = row.getBoundingClientRect();
      (document.elementFromPoint(left + across / 2, top + height / 2) as HTMLElement).click();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await Promise.all([...document.querySelectorAll<HTMLImageElement>("details[open] img")].map((image) => image.decode().catch(() => undefined)));
    }, at);
    const last = reading.open.at(-1);
    reading.open = fold === "more" && last !== undefined ? [last, fold] : [fold];
    checkRows(await tab.evaluate(readPage), reading, `${label}, ${fold === "more" ? "more projects" : profile.personalProjects[fold].title} open`);
    if (still && !fixed && (width === 1280 || width === 390)) await screenshot(`-${fold === "more" ? fold : `project-${fold + 1}`}`);
  }
  await context.close();
}

interface Shown { file: string; left: number; right: number; top: number; bottom: number; stretched: boolean; missed: boolean }
interface Page { left: number; right: number; overflow: number; rows: Array<{ folds: boolean; fold: number; height: number; images: Shown[] }> }

/** Runs in the page: every row that shows something, with its pictures. What a closed fold holds still has a size, but is not visible. */
function readPage(): Page {
  const main = document.querySelector("main") as HTMLElement;
  const { left, right } = main.getBoundingClientRect();
  const folds = [...main.querySelectorAll("details")];
  const rows = [...main.querySelectorAll<HTMLElement>("div, summary")].map((row) => {
    const images = [...row.querySelectorAll("img")].filter((image) => image.checkVisibility() && image.getBoundingClientRect().width > 0).map((image) => {
      const anchor = image.closest("a");
      // Every linked picture has to be hit in its middle and just inside its corners.
      const missed = anchor && [[0.5, 0.5], [0.02, 0.05], [0.98, 0.95]].some(([x, y]) => {
        window.scrollTo(0, image.getBoundingClientRect().top + window.scrollY - 200);
        const now = image.getBoundingClientRect();
        return document.elementFromPoint(now.left + now.width * x, now.top + now.height * y)?.closest("a") !== anchor;
      });
      window.scrollTo(0, 0);
      const box = image.getBoundingClientRect();
      const stretched = Math.abs(box.width / box.height / (image.naturalWidth / image.naturalHeight) - 1) > 0.03;
      return {
        file: image.naturalWidth > 0 ? image.currentSrc.split("/").at(-1) ?? "" : `${image.currentSrc} did not load`,
        left: box.left, right: box.right, top: box.top, bottom: box.bottom, stretched, missed: Boolean(missed)
      };
    });
    return { folds: row.tagName === "SUMMARY", fold: folds.indexOf(row.closest("details") as HTMLDetailsElement), height: row.getBoundingClientRect().height, images };
  }).filter((row) => row.images.length > 0);
  return { left, right, rows, overflow: document.documentElement.scrollWidth - innerWidth };
}

function checkRows(page: Page, reading: Reading, label: string): void {
  assert.ok(page.overflow <= 0, `${label}: the page scrolls sideways`);
  assert.deepEqual(page.rows.flatMap((row) => row.images.map((image) => image.file)), filesOnShow(profile, pictures, reading), `${label}: wrong pictures`);
  let bottom = page.rows[0].images[0].top;
  let before = { folds: false, fold: -1 };
  for (const { folds, fold, height, images } of page.rows) {
    // Rows touch, so that lanes and columns run on. There is air around a fold, below its row, and above its picture.
    const air = fold !== before.fold || before.folds || /\.(?:webp|avif)$/.test(images[0].file);
    for (const [index, image] of images.entries()) {
      assert.ok(!image.missed, `${label}: the link of ${image.file} cannot be clicked everywhere`);
      assert.ok(!image.stretched, `${label}: ${image.file} is out of shape`);
      const start = index ? images[index - 1].right : page.left;
      if (folds) assert.ok(image.left > start + 6 && image.left < start + 30, `${label}: ${image.file} does not stand beside its triangle`);
      else assert.ok(Math.abs(image.left - start) < 1, `${label}: ${image.file} starts in the wrong place`);
      const gap = image.top - bottom;
      assert.ok(gap > -1.5 && gap < (air ? 48 : 1.5), `${label}: a gap of ${gap}px above ${image.file}`);
    }
    const last = images[images.length - 1];
    if (folds) {
      assert.ok(last.right < page.right + 1, `${label}: ${last.file} runs over the edge`);
      assert.ok(height < last.bottom - last.top + 8, `${label}: ${last.file} fell onto a line below its triangle`);
    } else assert.ok(Math.abs(last.right - page.right) < 1, `${label}: ${last.file} does not reach the edge`);
    bottom = images[0].bottom;
    before = { folds, fold };
  }
}

/** Once its motion is over, every stroke of a moving picture has to stand where the still one has it. */
async function checkMotionEnds(browser: Browser, key: string, mode: Mode, theme: Theme): Promise<void> {
  const tab = await browser.newPage();
  await tab.goto(`${origin}/${pictureFile({ key, mode }, theme, true)}`);
  const { count, displaced } = await tab.evaluate(() => {
    const animations = document.getAnimations();
    animations.forEach((animation) => animation.finish());
    return { count: animations.length, displaced: [...document.querySelectorAll("rect")].filter((stroke) => getComputedStyle(stroke).transform !== "none").length };
  });
  assert.ok(count > 0, `${mode} ${key} does not move`);
  assert.equal(displaced, 0, `${mode} ${theme} ${key}: strokes are out of place after the motion`);
  await tab.close();
}

fs.rmSync(OUTPUT, { recursive: true, force: true });
fs.mkdirSync(OUTPUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
try {
  const views = (Object.keys(COLUMNS).map(Number) as Array<keyof typeof COLUMNS>).flatMap((width) => THEMES.flatMap((theme) => [false, true].flatMap((still) => [false, true].map((fixed): View => ({ width, theme, still, fixed })))));
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let view = views.shift(); view; view = views.shift()) await checkReadme(browser, view);
  }));
  for (const key of ["header", "metrics"]) for (const mode of ["wide", "narrow"] as const) for (const theme of THEMES) await checkMotionEnds(browser, key, mode, theme);
  console.log(`The README holds together at 6 widths, in both themes (also fixed on GitHub), with and without motion, folded and unfolded. Pictures: ${path.relative(PROJECT_ROOT, OUTPUT)}/`);
} finally {
  await browser.close();
  server.close();
}
