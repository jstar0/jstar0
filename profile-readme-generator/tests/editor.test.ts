import assert from "node:assert/strict";
import fs from "node:fs";
import { after, test } from "node:test";
import { createEditorServer } from "../src/editor-server.ts";
import { loadProfile, loadSnapshot, PROFILE_PATH } from "../src/model.ts";

const editor = await createEditorServer({ port: 0 });
after(() => editor.close());

test("the page gets the profile to edit and the numbers to show", async () => {
  const answer = await (await fetch(`${editor.url}/api/profile`)).json() as { data: unknown; projectPictures: string[]; github: { merges: number } };
  assert.deepEqual(answer.data, loadProfile());
  for (const { picture } of loadProfile().personalProjects) assert.ok(picture === undefined || answer.projectPictures.includes(picture.name));
  assert.equal(answer.github.merges, loadSnapshot().mergedPullRequests.length);
});

test("the preview shows the local pictures, in the theme asked for", async () => {
  const page = await (await fetch(`${editor.url}/preview?theme=dark`)).text();
  assert.match(page, /src="\/generated\/wide-dark-header-motion\.svg"/);
  assert.doesNotMatch(page, /wide-light|raw\.githubusercontent/);
});

test("a profile that cannot be drawn is refused and not saved", async () => {
  const before = fs.readFileSync(PROFILE_PATH, "utf8");
  const post = async (change: (data: ReturnType<typeof loadProfile>) => void) => {
    const data = loadProfile();
    change(data);
    const response = await fetch(`${editor.url}/api/profile`, { method: "POST", body: JSON.stringify({ data }) });
    return { status: response.status, ...await response.json() as { error: string } };
  };
  assert.match((await post((data) => { data.identity.intro = ""; })).error, /introduction/);
  assert.match((await post((data) => { data.upstreamExamples[0].pr = 1; })).error, /not among the merged/);
  assert.match((await post((data) => { data.personalProjects[0].picture = { name: "nowhere", alt: "Nothing" }; })).error, /"nowhere" is not complete/);
  assert.match((await post((data) => { data.personalProjects[0].picture = { name: "../poem", alt: "Elsewhere" }; })).error, /not the name of a project picture/);
  assert.match((await post((data) => { data.personalProjects[0].picture = { name: "poem", alt: "" }; })).error, /say what its picture shows/);
  const tooLong = await post((data) => { data.upstreamExamples[0].summary = "word ".repeat(40).trim(); });
  assert.equal(tooLong.status, 400);
  assert.match(tooLong.error, /too long for its picture/);
  assert.equal(fs.readFileSync(PROFILE_PATH, "utf8"), before);
});
