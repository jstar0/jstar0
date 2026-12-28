import { githubUsername, type Profile, type Project, type Snapshot } from "./model.ts";
import { aboutKey, footerText, MODES, moreLabel, pictureFile, rowKey, WIDTH, type Mode, type Picture, type Theme } from "./pictures.ts";
import { findProjectPicture, forSafari } from "./project-pictures.ts";
import { escapeAttribute } from "./text.ts";

/**
 * A profile README lives in the repository named after the user. Its pictures are addressed directly: GitHub sends a
 * relative path through a redirect first, which made every picture about 0.6 s slower.
 */
export function publishedAssets(profile: Profile): string {
  const username = githubUsername(profile);
  return `https://raw.githubusercontent.com/${username}/${username}/main/assets/`;
}

export interface ReadmeOptions {
  /** Where the pictures are; the published address by default. */
  assets?: string;
  /** Show one theme whatever the reader uses. For previews only. */
  theme?: Theme;
}

const PHONE = "(max-width: 640px)";
const STILL = "(prefers-reduced-motion: reduce)";
/** Screens with one pixel per point. GitHub removes the shorter way, `srcset="a 1x, b 2x"`, and keeps only the first. */
const PLAIN = "(max-resolution: 1.4dppx)";
/** The exact opposite; two separate ranges would leave a gap at fractional widths. */
const not = (condition: string): string => `not all and ${condition}`;

/** Stands in for a picture that is meant for another reader. It has no size, so the right one keeps the line to itself. */
export const BLANK_FILE = "none.svg";
export const BLANK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1" width="1000" height="1"/>';

export function renderReadme(profile: Profile, snapshot: Snapshot, pictures: Picture[], options: ReadmeOptions = {}): string {
  const assets = options.assets ?? publishedAssets(profile);

  /*
   * One <picture> per size (and per motion setting), each blank for everyone it is not made for. A single <picture>
   * with combined conditions does not work on GitHub: for readers who fixed a theme in their settings, its script
   * replaces every condition that mentions a colour scheme as a whole, and the width or motion part is lost.
   */
  interface Shown { file(theme: Theme, moving: boolean): string; alt: string; moves: boolean; themed: boolean; small?: string; share: number; align: "top" | "middle" }
  const element = (mode: Mode, { file, alt, moves, themed, small, share, align }: Shown): string => (moves ? [true, false] : [false]).map((moving) => {
    const others = [mode === "wide" ? PHONE : not(PHONE), ...(moves ? [moving ? STILL : not(STILL)] : [])];
    const base = options.theme ?? "light";
    const dark = themed && !options.theme ? 'media="(prefers-color-scheme: dark)" ' : "";
    // A browser takes the first source whose type it can show. Only Safari shows a video in the place of a picture, so that
    // type leads it to its own file, which is an AVIF all the same. A browser that cannot read AVIF gets the still picture.
    const avif = moving && file(base, true).endsWith(".avif");
    const source = (conditions: string, name: string) => `<source ${conditions}srcset="${assets}${name}">`;
    return "<picture>"
      + others.map((condition) => `<source media="${condition}" srcset="${assets}${BLANK_FILE}" width="0" height="0">`).join("")
      + (avif ? [{ type: 'type="video/mp4" ', of: forSafari }, { type: 'type="image/avif" ', of: String, half: small }].map(({ type, of, half }) =>
        (half ? source(`${type}media="${PLAIN}" `, half) : "") + (dark ? source(type + dark, of(file("dark", true))) : "") + source(type, of(file(base, true)))).join("") : "")
      + (dark ? source(dark, file("dark", moving && !avif)) : "")
      + `<img src="${assets}${file(base, moving && !avif)}" width="${share}%" alt="${escapeAttribute(alt)}" align="${align}"></picture>`;
  }).join("");

  /** A drawn picture, in every size it exists in. `alt` may differ where the two sizes do not say the same. */
  const show = (key: string, alt: string | Record<Mode, string>, align: Shown["align"] = "top"): string => MODES.map((mode) => {
    const drawn = pictures.find((item) => item.key === key && item.mode === mode);
    return drawn ? element(mode, {
      file: (theme, moving) => pictureFile({ key, mode }, theme, moving),
      alt: typeof alt === "string" ? alt : alt[mode],
      moves: drawn.moves, themed: true, align,
      share: Math.floor(drawn.width / WIDTH[mode] * 1000) / 10          // rounded down: a hair too wide would start a new line
    }) : "";
  }).join("");
  const showProjectPicture = ({ name, alt }: NonNullable<Project["picture"]>): string => {
    const { file, moves, themed, small } = findProjectPicture(name);
    return MODES.map((mode) => element(mode, { file: (theme, moving) => file(mode, theme, moving), alt, moves, themed, small: mode === "wide" ? small : undefined, share: 100, align: "top" })).join("");
  };

  const link = (href: string | undefined, name: string, content: string) =>
    href ? `<a href="${escapeAttribute(href)}" aria-label="${escapeAttribute(name)}">${content}</a>` : content;
  const line = (content: string) => `<div align="center">${content}</div>`;

  const plainProject = ({ title, description, url }: Project, index: number) =>
    line(link(url, title, show(rowKey("project", index), `${title}: ${description}`)));
  /*
   * The row is what one clicks to fold it out, so the link moves to the picture. The shared name keeps one open at a time.
   * On a desktop the line for the description is empty and gives the picture its distance from the row.
   */
  const foldedProject = ({ title, description, url, picture }: Project & Required<Pick<Project, "picture">>, index: number) => [
    `<details name="project"><summary>${show(rowKey("project", index), { wide: `${title}: ${description}`, narrow: title }, "middle")}</summary>`,
    `<div>${show(aboutKey(index), description)}</div>`,
    line(url ? `<a href="${escapeAttribute(url)}" title="${escapeAttribute(picture.tooltip ?? `Open ${title}`)}">${showProjectPicture(picture)}</a>` : showProjectPicture(picture)),
    "<br>",
    "</details>"
  ].join("\n");
  const more = profile.moreProjects ?? [];

  return `${[
    line(link(profile.homepageUrl ?? profile.profileUrl, profile.identity.name, show("header", profile.identity.name))),
    line(show("overview", profile.identity.intro)),
    // No space between the two halves of a row: GitHub would show it and push the second half onto its own line.
    ...profile.upstreamExamples.map(({ repository, pr, summary }, index) => {
      const key = rowKey("open", index);
      const described = `${summary} (#${pr})`;
      return line(link(`https://github.com/${repository}`, repository, show(`${key}-repo`, repository))
        + link(`https://github.com/${repository}/pull/${pr}`, described, show(`${key}-pr`, described)));
    }),
    line(show("projects-heading", "Projects of my own")),
    ...profile.personalProjects.map((project, index) => project.picture ? foldedProject({ ...project, picture: project.picture }, index) : plainProject(project, index)),
    ...(more.length ? [
      `<details><summary>${show("projects-more", moreLabel(more.length), "middle")}</summary>`,
      ...more.map((project, index) => plainProject(project, profile.personalProjects.length + index)),
      "</details>"
    ] : []),
    line(show("metrics", "Merged pull requests over the year, and the languages I write")),
    line(show("footer", footerText(snapshot)))
  ].join("\n")}\n`;
}
