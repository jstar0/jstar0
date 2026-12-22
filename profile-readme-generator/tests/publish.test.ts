import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { generate } from "../src/cli.ts";
import { loadProfile, loadSnapshot } from "../src/model.ts";
import { publishProfile, readAssetNames } from "../src/publish.ts";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "profile-publish-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const [generatedDir, destinationDir] = [path.join(root, "generated"), path.join(root, "profile")];
const manifest = path.join(destinationDir, ".profile-readme-assets.json");
generate(loadProfile(), loadSnapshot(), generatedDir);

test("publishing replaces its own old pictures and leaves other files alone", () => {
  fs.mkdirSync(path.join(destinationDir, "assets"), { recursive: true });
  fs.writeFileSync(manifest, JSON.stringify({ schemaVersion: 1, assets: ["old.png"] }));
  for (const name of ["old.png", "by-hand.png"]) fs.writeFileSync(path.join(destinationDir, "assets", name), "x");
  const { assets, pruned } = publishProfile({ generatedDir, destinationDir, pruneManaged: true });
  assert.deepEqual(pruned, ["old.png"]);
  assert.deepEqual(fs.readdirSync(path.join(destinationDir, "assets")).sort(), [...assets, "by-hand.png"].sort());
  assert.deepEqual(publishProfile({ generatedDir, destinationDir, check: true }).assets, assets);
});

test("the check notices a changed README, picture or list", () => {
  for (const file of ["README.md", "assets/wide-dark-footer.svg", "assets/poem-wide.webp", ".profile-readme-assets.json"]) {
    const target = path.join(destinationDir, file);
    const before = fs.readFileSync(target);
    fs.appendFileSync(target, "\n");
    assert.throws(() => publishProfile({ generatedDir, destinationDir, check: true }), new RegExp(`${path.basename(file).replaceAll(".", "\\.")} is stale`));
    fs.writeFileSync(target, before);
  }
});

test("a picture from anywhere else is refused", () => {
  assert.throws(() => readAssetNames('<img src="https://example.com/a.svg">', "https://ours/"), /from elsewhere/);
  assert.throws(() => readAssetNames('<img src="https://ours/../a.svg">', "https://ours/"), /from elsewhere/);
});

test("the same data always gives the same files", () => {
  const again = path.join(root, "again");
  generate(loadProfile(), loadSnapshot(), again);
  for (const name of fs.readdirSync(generatedDir)) assert.ok(fs.readFileSync(path.join(generatedDir, name)).equals(fs.readFileSync(path.join(again, name))), name);
});
