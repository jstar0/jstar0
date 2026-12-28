import type { Profile } from "./model.ts";
import { aboutKey, MODES, pictureFile, rowKey, type Mode, type Picture, type Theme } from "./pictures.ts";
import { findProjectPicture } from "./project-pictures.ts";

/** What a reader has in front of them. `plain`: a screen with one pixel per point. `open` lists the folds that are open: the number of a project, or "more". */
export interface Reading { mode: Mode; theme: Theme; still: boolean; plain?: boolean; open: Array<number | "more"> }

/** For the tests and the browser check: every file such a reader should see, from top to bottom. */
export function filesOnShow(profile: Profile, pictures: Picture[], { mode, theme, still, plain, open }: Reading): string[] {
  const shown = profile.personalProjects.length;
  const behindMore = new Set((profile.moreProjects ?? []).map((_, index) => rowKey("project", shown + index)));
  const folded = new Map(profile.personalProjects.flatMap(({ picture }, index) => picture ? [[index, findProjectPicture(picture.name)] as const] : []));
  return pictures.filter((item) => item.mode === mode).flatMap((item) => {
    const file = pictureFile(item, theme, item.moves && !still);
    if (behindMore.has(item.key)) return open.includes("more") ? [file] : [];
    for (const [index, picture] of folded) {
      const unfolded = open.includes(index) ? [mode === "wide" && plain && !still && picture.small || picture.file(mode, theme, picture.moves && !still)] : [];
      if (item.key === aboutKey(index)) return unfolded.length ? [file, ...unfolded] : [];
      if (item.key === rowKey("project", index)) return [file, ...(mode === MODES[0] ? unfolded : [])];
    }
    return [file];
  });
}
