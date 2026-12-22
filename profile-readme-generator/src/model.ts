import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface Project {
  title: string;
  description: string;
  note?: string;
  url?: string;
  /** With a picture, the row folds out and the picture carries the link. `name` is a set of files in assets/projects. */
  picture?: { name: string; alt: string; tooltip?: string };
}

/** Written by hand (or in the local editor). */
export interface Profile {
  profileUrl: string;
  homepageUrl?: string;
  identity: { name: string; intro: string };
  workstreams: Array<{ label: string; detail: string }>;
  upstreamExamples: Array<{ repository: string; pr: number; summary: string }>;
  personalProjects: Project[];
  /** Kept behind one more row, "Five more projects". They are plain rows; a picture they have waits here unused. */
  moreProjects?: Project[];
  counting: {
    /** Merges into these accounts are not "someone else's project"; their repositories feed the language share. */
    ownAccounts: string[];
    /** Repositories left out of the language share, such as a second copy of another one. */
    skipRepositories: string[];
  };
}

export interface MergedPullRequest {
  repository: string;
  number: number;
  mergedAt: string;
  stars: number;
}

/** Written by `pnpm sync:github` only. */
export interface Snapshot {
  schemaVersion: 2;
  username: string;
  fetchedAt: string;
  contributions: { total: number; days: Array<[date: string, count: number]> };
  mergedPullRequests: MergedPullRequest[];
  languages: Array<{ name: string; percentage: number }>;
  languageRepositories: string[];
}

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PROFILE_PATH = path.join(PROJECT_ROOT, "data", "profile.json");
export const SNAPSHOT_PATH = path.join(PROJECT_ROOT, "data", "github.snapshot.json");
export const GENERATED_DIR = path.join(PROJECT_ROOT, "generated");

const REPOSITORY = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const PICTURE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && !/[\r\n]/.test(value);
}

function isHttpsUrl(value: unknown): boolean {
  return isText(value) && URL.canParse(value) && new URL(value).protocol === "https:";
}

export function githubUsername(profile: Pick<Profile, "profileUrl">): string {
  const match = /^https:\/\/github\.com\/([A-Za-z0-9-]+)\/?$/.exec(profile.profileUrl ?? "");
  check(match, "profileUrl must be a github.com profile address");
  return match[1];
}

export function validateProfile(value: unknown): Profile {
  check(value !== null && typeof value === "object", "The profile must be an object");
  const profile = value as Profile;
  githubUsername(profile);
  check(profile.homepageUrl === undefined || isHttpsUrl(profile.homepageUrl), "homepageUrl must be an https address");
  check(isText(profile.identity?.name) && isText(profile.identity.intro), "The name and the introduction are required");
  check(profile.workstreams?.length === 3, "Exactly three workstreams are required");
  check(profile.workstreams.every((item) => isText(item.label) && isText(item.detail)), "Every workstream needs a label and a detail");
  check(profile.upstreamExamples?.length >= 1 && profile.upstreamExamples.length <= 8, "Choose one to eight upstream pull requests");
  for (const item of profile.upstreamExamples) {
    check(REPOSITORY.test(item.repository ?? ""), `Not a repository name (owner/name): ${item.repository}`);
    check(Number.isInteger(item.pr) && item.pr > 0, `${item.repository} needs a pull request number`);
    check(isText(item.summary), `${item.repository} #${item.pr} needs a summary`);
  }
  check(Array.isArray(profile.personalProjects), "personalProjects must be a list");
  check(profile.moreProjects === undefined || (Array.isArray(profile.moreProjects) && profile.moreProjects.length <= 8), "moreProjects must be a list of up to eight");
  for (const item of [...profile.personalProjects, ...profile.moreProjects ?? []]) {
    check(isText(item.title) && isText(item.description), "Every project needs a title and a description");
    check(item.url === undefined || isHttpsUrl(item.url), `${item.title} needs an https address, or none`);
    if (item.picture === undefined) continue;
    check(PICTURE_NAME.test(item.picture.name ?? ""), `${item.title}: not the name of a project picture: ${item.picture.name}`);
    check(isText(item.picture.alt), `${item.title}: say what its picture shows, for people who cannot see it`);
    check(item.picture.tooltip === undefined || isText(item.picture.tooltip), `${item.title}: the tooltip must be one line, or none`);
  }
  check(profile.counting?.ownAccounts?.length > 0, "counting.ownAccounts is required");
  check(Array.isArray(profile.counting.skipRepositories) && profile.counting.skipRepositories.every((name) => REPOSITORY.test(name)),
    "counting.skipRepositories must list owner/name");
  return profile;
}

export function validateSnapshot(value: unknown): Snapshot {
  const snapshot = value as Snapshot;
  check(snapshot?.schemaVersion === 2, "The GitHub snapshot is missing or old; run pnpm sync:github");
  check(snapshot.contributions.days.length >= 364, "The snapshot does not hold a full year of contributions");
  check(snapshot.languages.length > 0 && snapshot.languages.length <= 4, "The snapshot must hold one to four languages");
  return snapshot;
}

/** The pictures say when a chosen pull request was merged, so each one has to be in the snapshot. */
export function assertExamplesMerged(profile: Profile, snapshot: Snapshot): void {
  for (const { repository, pr } of profile.upstreamExamples) {
    check(snapshot.mergedPullRequests.some((item) => item.repository.toLowerCase() === repository.toLowerCase() && item.number === pr),
      `${repository} #${pr} is not among the merged pull requests in the last sync; check the number or sync again`);
  }
}

export const loadProfile = (file = PROFILE_PATH): Profile => validateProfile(JSON.parse(fs.readFileSync(file, "utf8")));
export const loadSnapshot = (file = SNAPSHOT_PATH): Snapshot => validateSnapshot(JSON.parse(fs.readFileSync(file, "utf8")));

/** Pretty JSON that keeps small records on one line, so a daily refresh stays readable in a diff. */
export function formatJson(value: unknown, indent = ""): string {
  const flat = JSON.stringify(value);
  if (value === null || typeof value !== "object" || (indent && flat.length <= 110 && !/^\[(\[|\{)/.test(flat))) {
    return flat.replace(/("(?:[^"\\]|\\.)*")|([,:])/g, (_all, text?: string, mark?: string) => text ?? `${mark} `);
  }
  const inner = `${indent}  `;
  const rows = Array.isArray(value)
    ? value.map((item) => inner + formatJson(item, inner))
    : Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => `${inner}${JSON.stringify(key)}: ${formatJson(item, inner)}`);
  const [open, close] = Array.isArray(value) ? "[]" : "{}";
  return rows.length ? `${open}\n${rows.join(",\n")}\n${indent}${close}` : `${open}${close}`;
}

export function writeFileAtomic(file: string, content: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  try {
    fs.writeFileSync(temporary, content);
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

export const writeJson = (file: string, value: unknown): void => writeFileAtomic(file, `${formatJson(value)}\n`);
