import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { generate, README_FILE } from "./cli.ts";
import { findToken, syncGithub } from "./github-sync.ts";
import {
  GENERATED_DIR, loadProfile, loadSnapshot, PROFILE_PATH, PROJECT_ROOT, validateProfile, writeJson,
  type Profile, type Snapshot
} from "./model.ts";
import { drawPictures, THEMES, type Theme } from "./pictures.ts";
import { listProjectPictures } from "./project-pictures.ts";
import { renderReadme } from "./readme.ts";

const EDITOR_ROOT = path.join(PROJECT_ROOT, "editor");
const MAX_BODY_BYTES = 2_000_000;

const CONTENT_TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".avif": "image/avif"
};

export interface EditorServer {
  url: string;
  close(): Promise<void>;
}

function send(response: ServerResponse, status: number, body: string, contentType: string): void {
  response.writeHead(status, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(body);
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  send(response, status, `${JSON.stringify(value)}\n`, "application/json; charset=utf-8");
}

function sendError(response: ServerResponse, status: number, message: string): void {
  sendJson(response, status, { ok: false, error: message });
}

/** What the page needs: the text people edit, and a summary of the numbers they cannot. */
function profileResponse(profile: Profile = loadProfile(), snapshot: Snapshot = loadSnapshot()): Record<string, unknown> {
  const merges = snapshot.mergedPullRequests;
  return {
    ok: true,
    data: profile,
    projectPictures: listProjectPictures(),
    github: {
      username: snapshot.username,
      fetchedAt: snapshot.fetchedAt,
      contributions: snapshot.contributions.total,
      merges: merges.length,
      projects: new Set(merges.map((item) => item.repository)).size,
      popularMerges: merges.filter((item) => item.stars >= 1000).length,
      languages: snapshot.languages,
      languageRepositories: snapshot.languageRepositories.length
    }
  };
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      body += chunk;
      if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) {
        reject(new Error("request body is too large"));
        request.destroy();
      }
    });
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });
}

function parseJsonBody(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("request body must be valid JSON");
  }
}

function staticFile(response: ServerResponse, root: string, relativePath: string): void {
  if (!/^[A-Za-z0-9._-]+$/.test(relativePath)) {
    sendError(response, 400, "invalid file name");
    return;
  }
  const filePath = path.join(root, relativePath);
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    sendError(response, 404, "file not found");
    return;
  }
  const contentType = CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? "application/octet-stream";
  response.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  fs.createReadStream(filePath).pipe(response);
}

/** The pictures inside a column as wide as GitHub's, on GitHub's own background. */
function previewHtml(theme?: Theme): string {
  const profile = loadProfile();
  const snapshot = loadSnapshot();
  const readme = renderReadme(profile, snapshot, drawPictures(profile, snapshot), { assets: "/generated/", theme });
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>README preview</title><style>
:root{color-scheme:${theme ?? "light dark"}}body{margin:0;padding:24px;background:light-dark(#fff,#0d1117);font:16px/1.5 -apple-system,sans-serif}main{max-width:846px;margin:0 auto;font-size:14px}img{max-width:100%}details{margin-bottom:16px}
</style><main>${readme}</main></html>`;
}

export function createEditorServer(options: { host?: string; port?: number } = {}): Promise<EditorServer> {
  const host = options.host ?? "127.0.0.1";
  const requestedPort = options.port ?? 4173;
  let mutation = Promise.resolve();

  function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const next = mutation.then(job, job);
    mutation = next.then(() => undefined, () => undefined);
    return next;
  }

  const server = http.createServer(async (request, response) => {
    try {
      const requestUrl = new URL(request.url ?? "/", `http://${host}`);
      const pathname = requestUrl.pathname;

      if (request.method === "GET" && pathname === "/") {
        staticFile(response, EDITOR_ROOT, "index.html");
        return;
      }
      if (request.method === "GET" && (pathname === "/app.js" || pathname === "/style.css")) {
        staticFile(response, EDITOR_ROOT, pathname.slice(1));
        return;
      }
      if (request.method === "GET" && pathname === "/preview") {
        const requestedTheme = requestUrl.searchParams.get("theme");
        send(response, 200, previewHtml(THEMES.find((theme) => theme === requestedTheme)), "text/html; charset=utf-8");
        return;
      }
      if (request.method === "GET" && pathname.startsWith("/generated/")) {
        staticFile(response, GENERATED_DIR, pathname.slice("/generated/".length));
        return;
      }
      if (request.method === "GET" && pathname === "/api/profile") {
        sendJson(response, 200, profileResponse());
        return;
      }
      if (request.method === "GET" && pathname === "/api/readme") {
        const readmePath = path.join(GENERATED_DIR, README_FILE);
        send(response, 200, fs.readFileSync(readmePath, "utf8"), "text/markdown; charset=utf-8");
        return;
      }

      if (request.method === "POST" && pathname === "/api/profile") {
        const body = parseJsonBody(await readBody(request)) as { data?: unknown };
        const profile = validateProfile(body?.data);
        await enqueue(async () => {
          generate(profile);                                   // a text that does not fit stops here, before anything is saved
          writeJson(PROFILE_PATH, profile);
        });
        sendJson(response, 200, profileResponse());
        return;
      }

      if (request.method === "POST" && pathname === "/api/sync") {
        await enqueue(async () => generate(loadProfile(), await syncGithub({ token: findToken() })));
        sendJson(response, 200, profileResponse());
        return;
      }

      sendError(response, 404, "route not found");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sendError(response, 400, message);
    }
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(requestedPort, host, () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("editor server did not expose a TCP address"));
        return;
      }
      resolve({
        url: `http://${host}:${address.port}`,
        close: () => new Promise<void>((closeResolve, closeReject) => {
          server.close((error) => error ? closeReject(error) : closeResolve());
        })
      });
    });
  });
}

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

if (import.meta.filename === path.resolve(process.argv[1] ?? "")) {
  const port = Number(argument("--port") ?? process.env.PORT ?? 4173);
  createEditorServer({ port }).then(({ url }) => {
    console.log(`Profile README editor: ${url}`);
  }).catch((error) => {
    console.error(error instanceof Error ? error.stack : error);
    process.exitCode = 1;
  });
}
