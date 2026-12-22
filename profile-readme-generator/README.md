# Profile README generator

Draws the README of a GitHub profile as a stack of SVG pictures and keeps its numbers up to date.

One vertical stroke is a slice of the past year. The name is drawn by daily contributions, every upstream row carries the same year as a lane, and the chart of merges stands on it. Blue is a day something was merged into someone else's project; amber is the pull request being described.

## Use it

```sh
pnpm install
pnpm editor            # edit the text at http://127.0.0.1:4173, with a live preview
pnpm sync:github       # read the numbers again
pnpm generate          # draw everything into generated/
pnpm publish:profile --prune-managed   # copy README.md and assets/ into the repository
```

It needs Node.js 22.18 or later, pnpm and [uv](https://docs.astral.sh/uv/). Every day the workflow in `.github/workflows/main.yml` syncs, draws, publishes and commits.

## What to change where

| To change | Edit |
| --- | --- |
| Introduction, chosen pull requests, projects, links | `data/profile.json`, by hand or in the editor |
| Which accounts and repositories count as your own | `counting` in `data/profile.json` |
| What a project shows when it is folded out | `assets/projects/`, and `picture` in `data/profile.json` |
| Look and layout | `src/pictures.ts`; the time axis is `src/year.ts` |
| The name | `assets/wordmark.svg`: one path per letter, then the full stop |
| Links, themes and sizes in the README itself | `src/readme.ts` |

`data/github.snapshot.json` is written by the sync. Do not edit it.

## Projects

A project in `personalProjects` with a `picture` is a row that folds out. Clicking the row opens it and closes the one before; the picture inside links to the project. Without a `picture` the row itself is the link. Projects in `moreProjects` are plain rows behind one more fold, "Five more projects".

`picture.name` is a set of files in `assets/projects/`, `picture.alt` says what is on them, and `picture.tooltip` is shown when the mouse rests on them. The file names say which versions there are:

| File | For |
| --- | --- |
| `<name>-wide.webp`, `<name>-narrow.webp` | desktop and phone; both are required |
| `<name>-wide-light.webp`, `<name>-wide-dark.webp`, and the same for `narrow` | instead of the two above, when the picture has a light and a dark version |
| the same names ending in `-motion.webp` | a moving version; the one without is for people who ask for less motion |

The desktop picture is as wide as the README column, 846 px, and the phone picture 308 px. Make them two and three times as large, and keep each file under 400 KB: a browser loads all of them with the page, also those in a closed fold.

## How the numbers are counted

- **Merged pull requests**: public ones by the user, without those into the accounts in `counting.ownAccounts`.
- **Contributions**: the public calendar on the profile page, as a signed-out visitor sees it.
- **Languages**: bytes per language over the public, original, unarchived repositories of the own accounts that hold at least one commit by the user. `counting.skipRepositories` leaves out second copies.

A chosen pull request has to be merged, or the sync stops with its name.

## Why it is built this way

- **Folds are GitHub's own.** `<details>` is the one interactive element a README may contain; styles and scripts are removed. The triangle belongs to GitHub, so the row beside it is drawn narrower and its title stands in the middle, level with the triangle.
- **A moving project picture is an animated WebP.** It starts when its fold is opened, while an animated SVG has already played unseen by then. It opens on a complete picture, so nobody waits for an animation to see it.
- **Many pictures instead of one.** GitHub gives a picture one link. Each repository, pull request and project is its own picture, so each keeps its own link. The two halves of a row must have nothing between them in the HTML, not even a space.
- **One `<picture>` per screen size.** A reader who fixed a theme in their GitHub settings gets every condition that names a colour scheme replaced as a whole, so "dark and narrow" would become "always". Each `<picture>` therefore holds simple conditions only, and shows the empty `none.svg` to everyone it is not made for.
- **Letters are drawn as shapes.** With an embedded font, Safari can show the strokes first and the words a moment later. `scripts/outline-text.py` turns all text into shapes with the real font and its kerning.
- **Pictures are addressed directly.** GitHub sends relative paths through a redirect, which made each picture about 0.6 s slower. The README therefore always shows the pictures on `main`: on a branch or in a pull request, use `pnpm editor` to see the new ones.
- **No background colour.** The pictures sit on whatever GitHub theme is behind them.
- **Words appear only when a picture cannot.** Every picture has an `alt` text; there is no second, visible copy.
- **The layout moves with the data.** The year shifts by a day every day, so the chart moves down before its bars reach the title, and text that would not fit stops the build.

## Checks

`pnpm qa` checks types, draws everything, runs the tests, and opens the result in a browser at six widths, in both themes (also when the theme is fixed on GitHub), with and without motion, with every fold closed and then opened one by one. It looks at which picture each reader gets, gaps and edges, whether every link can be clicked, and that motion ends on the still picture. Screenshots go to `qa/output/`. Playwright's Chromium is used by default; set `CHROME_PATH` to use an installed Chrome.

Inter is used under the [SIL Open Font License](assets/fonts/Inter-LICENSE.txt).
