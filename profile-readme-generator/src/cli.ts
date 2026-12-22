import fs from "node:fs";
import path from "node:path";
import { assertExamplesMerged, GENERATED_DIR, loadProfile, loadSnapshot, PROJECT_ROOT, type Profile, type Snapshot } from "./model.ts";
import { outlineText } from "./outline.ts";
import { drawPictures, renderPictures } from "./pictures.ts";
import { PROJECT_PICTURES_DIR, usedProjectPictures } from "./project-pictures.ts";
import { BLANK_FILE, BLANK_SVG, renderReadme } from "./readme.ts";

export const README_FILE = "README.generated.md";

/** Draw everything first and write last, so a picture that cannot be drawn leaves the previous result in place. */
export function generate(profile: Profile = loadProfile(), snapshot: Snapshot = loadSnapshot(), directory = GENERATED_DIR): { pictures: number; files: number; bytes: number } {
  assertExamplesMerged(profile, snapshot);
  const pictures = drawPictures(profile, snapshot);
  const readme = renderReadme(profile, snapshot, pictures);
  const files: Record<string, string | Buffer> = {
    ...outlineText(renderPictures(pictures)),
    [BLANK_FILE]: BLANK_SVG,
    ...Object.fromEntries(usedProjectPictures(profile).map((name) => [name, fs.readFileSync(path.join(PROJECT_PICTURES_DIR, name))]))
  };
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(directory, name), content);
  fs.writeFileSync(path.join(directory, README_FILE), readme);
  return {
    pictures: new Set(pictures.map((item) => item.key)).size + profile.personalProjects.filter((item) => item.picture).length,
    files: Object.keys(files).length,
    bytes: Object.values(files).reduce((sum, content) => sum + content.length, 0)
  };
}

if (import.meta.filename === path.resolve(process.argv[1] ?? "")) {
  const { pictures, files, bytes } = generate();
  console.log(`${pictures} pictures in ${files} files (${Math.round(bytes / 1024)} KB) in ${path.relative(PROJECT_ROOT, GENERATED_DIR)}/`);
}
