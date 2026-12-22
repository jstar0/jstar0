import fs from "node:fs";
import path from "node:path";
import { PROJECT_ROOT, type Profile } from "./model.ts";
import { MODES, THEMES, type Mode, type Theme } from "./pictures.ts";

/*
 * What a project shows when it is folded out: pictures made by hand, not drawn from data. Their names say what they are:
 *   <name>-<wide|narrow>[-<light|dark>][-motion].webp
 * With a light one there has to be a dark one; with a moving one, a still one for people who ask for less motion.
 */
export const PROJECT_PICTURES_DIR = path.join(PROJECT_ROOT, "assets", "projects");

export interface ProjectPicture {
  themed: boolean;
  moves: boolean;
  file(mode: Mode, theme: Theme, moving: boolean): string;
  /** Every version there is. */
  files: string[];
}

export function findProjectPicture(name: string, directory = PROJECT_PICTURES_DIR): ProjectPicture {
  const there = new Set(fs.readdirSync(directory).filter((file) => file.startsWith(`${name}-`) && /^-(?:wide|narrow)(?:-light|-dark)?(?:-motion)?\.webp$/.test(file.slice(name.length))));
  const themed = [...there].some((file) => /-(?:light|dark)(?:-motion)?\.webp$/.test(file));
  const moves = [...there].some((file) => file.endsWith("-motion.webp"));
  const file = (mode: Mode, theme: Theme, moving: boolean) => `${name}-${mode}${themed ? `-${theme}` : ""}${moving ? "-motion" : ""}.webp`;
  const files = [...new Set(MODES.flatMap((mode) => THEMES.flatMap((theme) => (moves ? [false, true] : [false]).map((moving) => file(mode, theme, moving)))))];
  const missing = files.filter((wanted) => !there.has(wanted));
  if (missing.length) throw new Error(`The project picture "${name}" is not complete; missing in assets/projects: ${missing.join(", ")}`);
  return { themed, moves, file, files };
}

/** The names a project can choose from. */
export function listProjectPictures(directory = PROJECT_PICTURES_DIR): string[] {
  return [...new Set(fs.readdirSync(directory).flatMap((file) => /^(.+?)-(?:wide|narrow)(?:-light|-dark)?(?:-motion)?\.webp$/.exec(file)?.[1] ?? []))].sort();
}

/** The files the README of this profile shows. */
export function usedProjectPictures(profile: Profile): string[] {
  return [...new Set(profile.personalProjects.flatMap(({ picture }) => picture ? findProjectPicture(picture.name).files : []))];
}
