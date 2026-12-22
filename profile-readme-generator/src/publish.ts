import fs from "node:fs";
import path from "node:path";
import { README_FILE } from "./cli.ts";
import { GENERATED_DIR, loadProfile, PROJECT_ROOT, writeFileAtomic } from "./model.ts";
import { publishedAssets } from "./readme.ts";

/** Lists the pictures this generator put into the repository, so later runs only ever remove their own. */
const MANIFEST_FILE = ".profile-readme-assets.json";
const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

export interface PublishOptions {
  destinationDir: string;
  generatedDir?: string;
  /** Compare only; write nothing. */
  check?: boolean;
  /** Remove pictures from an earlier run that are no longer used. */
  pruneManaged?: boolean;
}

function readManifest(directory: string): string[] {
  const file = path.join(directory, MANIFEST_FILE);
  if (!fs.existsSync(file)) return [];
  const { schemaVersion, assets } = JSON.parse(fs.readFileSync(file, "utf8")) as { schemaVersion?: number; assets?: string[] };
  if (schemaVersion !== 1 || !Array.isArray(assets) || !assets.every((name) => SAFE_NAME.test(name))) throw new Error(`${MANIFEST_FILE} is not valid`);
  return assets;
}

/** Every picture the README shows. All of them have to be ours. */
export function readAssetNames(readme: string, assets: string): string[] {
  const names = [...readme.matchAll(/\b(?:src|srcset)="([^"]+)"/g)].map(([, address]) => {
    const name = address.slice(assets.length);
    if (!address.startsWith(assets) || !SAFE_NAME.test(name)) throw new Error(`The README shows a picture from elsewhere: ${address}`);
    return name;
  });
  if (names.length === 0) throw new Error("The README shows no pictures");
  return [...new Set(names)].sort();
}

export function publishProfile(options: PublishOptions): { assets: string[]; pruned: string[] } {
  const source = options.generatedDir ?? GENERATED_DIR;
  const destination = path.resolve(options.destinationDir);
  const readme = fs.readFileSync(path.join(source, README_FILE));
  const assets = readAssetNames(readme.toString("utf8"), publishedAssets(loadProfile()));
  const wanted = new Map<string, Buffer>([
    ...assets.map((name): [string, Buffer] => [path.join("assets", name), fs.readFileSync(path.join(source, name))]),
    ["README.md", readme],
    [MANIFEST_FILE, Buffer.from(`${JSON.stringify({ schemaVersion: 1, assets }, null, 2)}\n`)]
  ]);

  if (options.check) {
    for (const [name, content] of wanted) {
      const file = path.join(destination, name);
      if (!fs.existsSync(file) || !fs.readFileSync(file).equals(content)) throw new Error(`${name} is stale or missing; run pnpm publish:profile`);
    }
    return { assets, pruned: [] };
  }

  const pruned = options.pruneManaged ? readManifest(destination).filter((name) => !assets.includes(name)) : [];
  for (const [name, content] of wanted) writeFileAtomic(path.join(destination, name), content);
  for (const name of pruned) fs.rmSync(path.join(destination, "assets", name), { force: true });
  return { assets, pruned };
}

if (import.meta.filename === path.resolve(process.argv[1] ?? "")) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--destination");
  const destinationDir = at >= 0 ? args[at + 1] : path.resolve(PROJECT_ROOT, "..");
  const check = args.includes("--check");
  const { assets, pruned } = publishProfile({ destinationDir, check, pruneManaged: args.includes("--prune-managed") });
  console.log(check ? `README.md and ${assets.length} pictures are up to date` : `Wrote README.md and ${assets.length} pictures; removed ${pruned.length} old ones`);
}
