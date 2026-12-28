import fs from "node:fs";
import path from "node:path";
import { PROJECT_ROOT, type Profile } from "./model.ts";
import { MODES, THEMES, type Mode, type Theme } from "./pictures.ts";

/*
 * What a project shows when it is folded out: pictures made by hand, not drawn from data. Their names say what they are:
 *   <name>-<wide|narrow>[-<light|dark>].webp, and the same with -motion.webp or -motion.avif when it moves
 * With a light one there has to be a dark one; with a moving one, a still one for people who ask for less motion.
 * AVIF holds many frames in little space; a browser that cannot read it gets the still picture. Safari has to decode a
 * moving AVIF from the last key frame again for every frame it shows, so it gets a file of its own with many key frames,
 * -motion-safari.avif. The others would only have more to load with it.
 * On a screen with one pixel per point half the width is enough: <name>-wide-motion-1x.avif, if there is one.
 */
export const PROJECT_PICTURES_DIR = path.join(PROJECT_ROOT, "assets", "projects");
const MOVING = /-motion\.(?:webp|avif)$/;
const PICTURE = /^(.+?)-(?:wide|narrow)(?:-light|-dark)?(?:\.webp|-motion\.webp|-motion(?:-safari|-1x)?\.avif)$/;

export const forSafari = (film: string): string => film.replace(/\.avif$/, "-safari.avif");
export const forPlainScreens = (film: string): string => film.replace(/\.avif$/, "-1x.avif");

export interface ProjectPicture {
  themed: boolean;
  moves: boolean;
  file(mode: Mode, theme: Theme, moving: boolean): string;
  /** The desktop film for screens with one pixel per point. */
  small?: string;
  /** Every version there is. */
  files: string[];
}

export function findProjectPicture(name: string, directory = PROJECT_PICTURES_DIR): ProjectPicture {
  const there = new Set(fs.readdirSync(directory).filter((file) => PICTURE.exec(file)?.[1] === name));
  const themed = [...there].some((file) => /-(?:light|dark)(?:-motion)?\.(?:webp|avif)$/.test(file));
  const film = [...there].find((file) => MOVING.test(file));
  const moves = film !== undefined;
  const kind = film?.endsWith(".avif") ? "avif" : "webp";
  const file = (mode: Mode, theme: Theme, moving: boolean) => `${name}-${mode}${themed ? `-${theme}` : ""}${moving ? `-motion.${kind}` : ".webp"}`;
  const files = [...new Set(MODES.flatMap((mode) => THEMES.flatMap((theme) => [file(mode, theme, false), ...(moves ? [file(mode, theme, true)] : []), ...(kind === "avif" ? [forSafari(file(mode, theme, true))] : [])])))];
  const missing = files.filter((wanted) => !there.has(wanted));
  const half = forPlainScreens(`${name}-wide-motion.avif`);
  const small = !themed && there.has(half) ? half : undefined;
  if (missing.length) throw new Error(`The project picture "${name}" is not complete; missing in assets/projects: ${missing.join(", ")}`);
  return { themed, moves, file, small, files: small ? [...files, small] : files };
}

/** The names a project can choose from. */
export function listProjectPictures(directory = PROJECT_PICTURES_DIR): string[] {
  return [...new Set(fs.readdirSync(directory).flatMap((file) => PICTURE.exec(file)?.[1] ?? []))].sort();
}

/** The files the README of this profile shows. */
export function usedProjectPictures(profile: Profile): string[] {
  return [...new Set(profile.personalProjects.flatMap(({ picture }) => picture ? findProjectPicture(picture.name).files : []))];
}
