import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  assertExamplesMerged, githubUsername, loadProfile, PROFILE_PATH, PROJECT_ROOT, SNAPSHOT_PATH, validateSnapshot, writeJson,
  type MergedPullRequest, type Snapshot
} from "./model.ts";

const API = "https://api.github.com";
const USER_AGENT = "profile-readme-generator";
const TIMEOUT_MS = 30_000;
const CONCURRENCY = 8;

type Days = Snapshot["contributions"]["days"];

class GithubClient {
  private readonly token?: string;

  constructor(token?: string) {
    this.token = token;
  }

  /** Read one address. Server errors and dropped connections get two more tries; a daily job should not fail on one of them. */
  async text(url: string, init: RequestInit = {}): Promise<string> {
    for (let attempt = 1; ; attempt += 1) {
      let problem: string;
      try {
        const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
        const body = await response.text();
        if (response.ok) return body;
        problem = `GitHub answered ${response.status} for ${url}: ${body.slice(0, 200)}`;
        if (response.status < 500) throw Object.assign(new Error(problem), { final: true });
      } catch (error) {
        if ((error as { final?: boolean }).final) throw error;
        problem ??= `Could not reach ${url}: ${error instanceof Error ? error.message : error}`;
      }
      if (attempt === 3) throw new Error(problem);
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }

  async json<T>(address: string, init: RequestInit = {}): Promise<T | undefined> {
    const body = await this.text(`${API}${address}`, {
      ...init,
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": USER_AGENT,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {})
      }
    });
    return body ? JSON.parse(body) as T : undefined;         // an empty repository answers with nothing
  }

  async pages<T>(address: string, read: (page: unknown) => T[] = (page) => page as T[]): Promise<T[]> {
    const all: T[] = [];
    for (let page = 1; page <= 10; page += 1) {
      const items = read(await this.json(`${address}${address.includes("?") ? "&" : "?"}per_page=100&page=${page}`));
      all.push(...items);
      if (items.length < 100) break;
    }
    return all;
  }

  get signedIn(): boolean {
    return Boolean(this.token);
  }
}

async function mapConcurrent<T, R>(items: T[], mapper: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await mapper(items[index]);
    }
  }));
  return results;
}

/** Read GitHub's public contribution calendar: the same one a signed-out visitor sees. */
export function parseContributionCalendar(html: string): { total: number; days: Days } {
  const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  const tips = new Map([...html.matchAll(/<tool-tip\b([^>]*)>([^<]*)<\/tool-tip>/g)].map((match) => [attribute(match[1], "for"), match[2].trim()]));
  const days: Days = [];
  for (const [, cell] of html.matchAll(/<td\b([^>]*)>/g)) {
    const date = attribute(cell, "data-date");
    if (!date) continue;
    const tip = tips.get(attribute(cell, "id")) ?? "";
    const count = /^([\d,]+) contribution/.exec(tip)?.[1];
    if (!count && !/^No contributions/.test(tip)) throw new Error(`Could not read the contribution count for ${date}`);
    days.push([date, Number((count ?? "0").replaceAll(",", ""))]);
  }
  if (days.length === 0) throw new Error("The contribution calendar holds no days");
  days.sort(([left], [right]) => left.localeCompare(right));
  const total = /([\d,]+)\s+contributions?\s+in\s+the\s+last\s+year/.exec(html)?.[1].replaceAll(",", "");
  return { total: total ? Number(total) : days.reduce((sum, [, count]) => sum + count, 0), days };
}

async function fetchContributions(client: GithubClient, username: string): Promise<{ total: number; days: Days }> {
  try {
    return parseContributionCalendar(await client.text(`https://github.com/users/${username}/contributions`, {
      headers: { Accept: "text/html", "User-Agent": `Mozilla/5.0 ${USER_AGENT}` }
    }));
  } catch (error) {
    if (!client.signedIn) throw error;
    const answer = await client.json<{
      data?: { user?: { contributionsCollection: { contributionCalendar: {
        totalContributions: number;
        weeks: Array<{ contributionDays: Array<{ date: string; contributionCount: number }> }>;
      } } } };
    }>("/graphql", {
      method: "POST",
      body: JSON.stringify({
        query: "query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}}}",
        variables: { login: username }
      })
    });
    const calendar = answer?.data?.user?.contributionsCollection.contributionCalendar;
    if (!calendar) throw error;
    return {
      total: calendar.totalContributions,
      days: calendar.weeks.flatMap((week) => week.contributionDays.map((day): [string, number] => [day.date, day.contributionCount]))
    };
  }
}

/** Keep only what the pictures use; titles, bodies and labels from other people's repositories stay out of this one. */
export function readSearchItem(value: unknown): Omit<MergedPullRequest, "stars"> {
  const item = value as { repository_url?: string; number?: number; pull_request?: { merged_at?: string } };
  const repository = /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)$/.exec(item?.repository_url ?? "")?.[1];
  const mergedAt = item?.pull_request?.merged_at;
  if (!repository || !Number.isInteger(item.number) || !mergedAt || Number.isNaN(Date.parse(mergedAt))) {
    throw new Error("GitHub search returned an incomplete pull request");
  }
  return { repository, number: item.number as number, mergedAt };
}

export const mergedPullRequestQuery = (username: string): string => `author:${username} type:pr is:merged is:public`;

const isOwn = (repository: string, accounts: string[]): boolean =>
  accounts.some((account) => repository.toLowerCase().startsWith(`${account.toLowerCase()}/`));

async function fetchUpstreamMerges(client: GithubClient, username: string, ownAccounts: string[]): Promise<MergedPullRequest[]> {
  const query = encodeURIComponent(mergedPullRequestQuery(username));
  const items = await client.pages(`/search/issues?q=${query}&sort=created&order=asc`, (page) => (page as { items: unknown[] }).items);
  const merges = items.map(readSearchItem).filter((item) => !isOwn(item.repository, ownAccounts));
  const names = [...new Set(merges.map((item) => item.repository))];
  const stars = new Map(await mapConcurrent(names, async (name): Promise<[string, number]> => {
    const repository = await client.json<{ stargazers_count: number }>(`/repos/${name}`);
    return [name, repository?.stargazers_count ?? 0];
  }));
  return merges
    .map((item) => ({ ...item, stars: stars.get(item.repository) ?? 0 }))
    .sort((left, right) => left.mergedAt.localeCompare(right.mergedAt) || left.repository.localeCompare(right.repository) || left.number - right.number);
}

/** The three largest languages and the rest, adding up to exactly 100. */
export function shareLanguages(bytes: Map<string, number>): Snapshot["languages"] {
  const sorted = [...bytes].filter(([, size]) => size > 0).sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]));
  const total = sorted.reduce((sum, [, size]) => sum + size, 0);
  const shares = sorted.slice(0, 3).map(([name, size]) => ({ name, percentage: Number((size / total * 100).toFixed(2)) }));
  const rest = Number((100 - shares.reduce((sum, item) => sum + item.percentage, 0)).toFixed(2));
  if (sorted.length > 3) return [...shares, { name: "Other", percentage: rest }];
  if (shares.length > 0) shares[0].percentage = Number((shares[0].percentage + rest).toFixed(2));
  return shares;
}

/** Public, original repositories of the own accounts that hold at least one commit by the user. */
async function fetchLanguages(client: GithubClient, username: string, ownAccounts: string[], skip: string[]): Promise<Pick<Snapshot, "languages" | "languageRepositories">> {
  const owned = (await mapConcurrent(ownAccounts, (account) =>
    client.pages<{ full_name: string; fork: boolean; archived: boolean }>(`/users/${account}/repos?type=owner`))).flat();
  const skipped = new Set(skip.map((name) => name.toLowerCase()));
  const candidates = owned.filter((item) => !item.fork && !item.archived && !skipped.has(item.full_name.toLowerCase())).map((item) => item.full_name);
  const bytes = new Map<string, number>();
  const counted = (await mapConcurrent(candidates, async (name) => {
    const people = await client.json<Array<{ login?: string }>>(`/repos/${name}/contributors?per_page=100`) ?? [];
    if (!people.some((person) => person.login?.toLowerCase() === username.toLowerCase())) return undefined;
    for (const [language, size] of Object.entries(await client.json<Record<string, number>>(`/repos/${name}/languages`) ?? {})) {
      bytes.set(language, (bytes.get(language) ?? 0) + size);
    }
    return name;
  })).filter((name): name is string => Boolean(name));
  return { languages: shareLanguages(bytes), languageRepositories: counted.sort((left, right) => left.localeCompare(right)) };
}

export function findToken(): string | undefined {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) return token;
  try {
    return execFileSync("gh", ["auth", "token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || undefined;
  } catch {
    return undefined;
  }
}

export async function syncGithub(options: { profilePath?: string; snapshotPath?: string; token?: string } = {}): Promise<Snapshot> {
  const profile = loadProfile(options.profilePath ?? PROFILE_PATH);
  const username = githubUsername(profile);
  const { ownAccounts, skipRepositories } = profile.counting;
  const client = new GithubClient(options.token);
  const fetchedAt = new Date().toISOString();
  const [contributions, mergedPullRequests, languages] = await Promise.all([
    fetchContributions(client, username),
    fetchUpstreamMerges(client, username, ownAccounts),
    fetchLanguages(client, username, ownAccounts, skipRepositories)
  ]);
  const snapshot = validateSnapshot({ schemaVersion: 2, username, fetchedAt, contributions, mergedPullRequests, ...languages });
  assertExamplesMerged(profile, snapshot);
  writeJson(options.snapshotPath ?? SNAPSHOT_PATH, snapshot);
  return snapshot;
}

if (import.meta.filename === path.resolve(process.argv[1] ?? "")) {
  const snapshot = await syncGithub({ token: findToken() });
  const { contributions, mergedPullRequests, languages, languageRepositories } = snapshot;
  console.log(`@${snapshot.username}: ${contributions.total} contributions in the last year`);
  console.log(`${mergedPullRequests.length} merges into ${new Set(mergedPullRequests.map((item) => item.repository)).size} projects of other people`);
  console.log(`${languages.map((item) => `${item.name} ${item.percentage}%`).join(", ")} over ${languageRepositories.length} repositories`);
  console.log(`Wrote ${path.relative(PROJECT_ROOT, SNAPSHOT_PATH)}`);
}
