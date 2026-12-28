import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { loadProfile } from "../src/model.ts";
import { findProjectPicture, listProjectPictures, PROJECT_PICTURES_DIR } from "../src/project-pictures.ts";

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "profile-pictures-"));
after(() => fs.rmSync(directory, { recursive: true, force: true }));
for (const file of ["plain-wide.webp", "plain-narrow.webp", "plain-two-wide.webp", "plain-two-narrow.webp", "half-wide.webp", "night-wide-light.webp", "night-wide-dark.webp", "night-narrow-light.webp",
  "both-wide-light.webp", "both-wide-dark.webp", "both-narrow-light.webp", "both-narrow-dark.webp", "both-wide-light-motion.webp", "both-wide-dark-motion.webp", "both-narrow-light-motion.webp", "both-narrow-dark-motion.webp",
  "film-wide.webp", "film-narrow.webp", "film-wide-motion.avif", "film-narrow-motion.avif", "film-wide-motion-safari.avif", "film-narrow-motion-safari.avif",
  "dense-wide.webp", "dense-narrow.webp", "dense-wide-motion.avif", "dense-narrow-motion.avif", "dense-wide-motion-safari.avif", "dense-narrow-motion-safari.avif", "dense-wide-motion-1x.avif",
  "reel-wide.webp", "reel-narrow.webp", "reel-wide-motion.avif", "reel-narrow-motion.avif", "notes.txt"]) fs.writeFileSync(path.join(directory, file), "x");

test("the names of the files say which versions a picture has", () => {
  assert.deepEqual(findProjectPicture("plain", directory).files, ["plain-wide.webp", "plain-narrow.webp"]);
  const both = findProjectPicture("both", directory);
  assert.deepEqual([both.themed, both.moves, both.files.length], [true, true, 8]);
  assert.equal(both.file("narrow", "dark", true), "both-narrow-dark-motion.webp");
  assert.deepEqual(findProjectPicture("film", directory).files, ["film-wide.webp", "film-wide-motion.avif", "film-wide-motion-safari.avif", "film-narrow.webp", "film-narrow-motion.avif", "film-narrow-motion-safari.avif"]);
  assert.equal(findProjectPicture("film", directory).small, undefined);
  assert.equal(findProjectPicture("dense", directory).small, "dense-wide-motion-1x.avif");
  assert.equal(findProjectPicture("dense", directory).files.length, 7);
  assert.deepEqual(listProjectPictures(directory), ["both", "dense", "film", "half", "night", "plain", "plain-two", "reel"]);
});

test("a missing version stops the build and is named", () => {
  assert.throws(() => findProjectPicture("half", directory), /missing in assets\/projects: half-narrow\.webp$/);
  assert.throws(() => findProjectPicture("night", directory), /missing in assets\/projects: night-narrow-dark\.webp$/);
  assert.throws(() => findProjectPicture("reel", directory), /missing in assets\/projects: reel-wide-motion-safari\.avif, reel-narrow-motion-safari\.avif$/);
});

test("the profile's own pictures are complete, and light enough to load in the background", () => {
  for (const { picture } of loadProfile().personalProjects) {
    if (!picture) continue;
    for (const file of findProjectPicture(picture.name).files) assert.ok(fs.statSync(path.join(PROJECT_PICTURES_DIR, file)).size < (file.endsWith(".avif") ? 3_300_000 : 400_000), file);
  }
});
