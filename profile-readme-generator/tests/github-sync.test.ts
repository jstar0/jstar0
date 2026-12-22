import assert from "node:assert/strict";
import { test } from "node:test";
import { mergedPullRequestQuery, parseContributionCalendar, readSearchItem, shareLanguages } from "../src/github-sync.ts";
import { assertExamplesMerged, formatJson, loadProfile, loadSnapshot, validateProfile, type Profile } from "../src/model.ts";

const calendar = `<h2>1,212 contributions in the last year</h2><table><tr>
  <td tabindex="0" data-date="2026-02-02" id="day-b" data-level="2"></td><tool-tip id="tip-b" for="day-b">1,204 contributions on February 2nd.</tool-tip>
  <td tabindex="0" data-date="2026-02-01" id="day-a" data-level="0"></td><tool-tip id="tip-a" for="day-a">No contributions on February 1st.</tool-tip>
  <td data-date="2026-09-03" id="day-c" data-level="4"></td><tool-tip for="day-c">1 contribution on September 3rd.</tool-tip></tr></table>`;

test("the public calendar is read day by day, oldest first", () => {
  assert.deepEqual(parseContributionCalendar(calendar), { total: 1212, days: [["2026-02-01", 0], ["2026-02-02", 1204], ["2026-09-03", 1]] });
  assert.throws(() => parseContributionCalendar(calendar.replace("No contributions", "Nothing")), /2026-02-01/);
  assert.throws(() => parseContributionCalendar("<html></html>"), /no days/);
});

test("only the repository, number and merge date of a pull request are kept", () => {
  const item = {
    repository_url: "https://api.github.com/repos/example/project", number: 7, title: "x", body: "text by someone else",
    pull_request: { merged_at: "2026-09-03T00:00:00Z" }
  };
  assert.deepEqual(readSearchItem(item), { repository: "example/project", number: 7, mergedAt: "2026-09-03T00:00:00Z" });
  assert.throws(() => readSearchItem({ ...item, pull_request: {} }), /incomplete/);
  assert.throws(() => readSearchItem({ ...item, repository_url: "https://example.com/repos/example/project" }), /incomplete/);
  assert.match(mergedPullRequestQuery("someone"), /is:public/);
});

test("language shares add up to 100", () => {
  assert.deepEqual(shareLanguages(new Map([["Go", 600], ["Rust", 100], ["C", 50], ["Shell", 250], ["Empty", 0]])), [
    { name: "Go", percentage: 60 }, { name: "Shell", percentage: 25 }, { name: "Rust", percentage: 10 }, { name: "Other", percentage: 5 }
  ]);
  assert.equal(shareLanguages(new Map([["Go", 1], ["C", 1], ["D", 1]])).reduce((sum, item) => sum + item.percentage * 100, 0), 10_000);
});

test("the checked-in snapshot belongs to the checked-in profile", () => {
  const [profile, snapshot] = [loadProfile(), loadSnapshot()];
  assertExamplesMerged(profile, snapshot);
  assert.equal(profile.profileUrl, `https://github.com/${snapshot.username}`);
  const own = profile.counting.ownAccounts.map((account) => `${account.toLowerCase()}/`);
  assert.ok(snapshot.mergedPullRequests.every((item) => !own.some((account) => item.repository.toLowerCase().startsWith(account))), "a merge into an own repository was counted");
  assert.ok(snapshot.languageRepositories.every((name) => !profile.counting.skipRepositories.includes(name)));
  assert.equal(Math.round(snapshot.languages.reduce((sum, item) => sum + item.percentage, 0)), 100);
  assert.throws(() => assertExamplesMerged({ ...profile, upstreamExamples: [{ repository: "example/project", pr: 1, summary: "x" }] }, snapshot), /example\/project #1/);
});

test("a wrong profile is refused with a reason", () => {
  const broken = (change: (profile: Profile) => void) => { const copy = structuredClone(loadProfile()); change(copy); return () => validateProfile(copy); };
  assert.throws(broken((item) => { item.profileUrl = "https://example.com/x"; }), /profileUrl/);
  assert.throws(broken((item) => { item.upstreamExamples = []; }), /one to eight/);
  assert.throws(broken((item) => { item.upstreamExamples[0].repository = "no-owner"; }), /owner\/name/);
  assert.throws(broken((item) => { item.personalProjects[0].url = "javascript:alert(1)"; }), /https/);
});

test("saved JSON reads back the same", () => {
  for (const value of [loadProfile(), loadSnapshot(), { a: [], b: {}, c: "x: 1, {y}", d: null }]) assert.deepEqual(JSON.parse(formatJson(value)), JSON.parse(JSON.stringify(value)));
});
