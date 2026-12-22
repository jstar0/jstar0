"""Read {name: svg} from stdin, turn every <text> into shapes, write {name: svg} to stdout.

Text is laid out with the real font (kerning included). A letter used twice in a picture is stored once.
"""
import html
import io
import json
import re
import sys
from pathlib import Path

import uharfbuzz as hb
from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont

FONTS = Path(__file__).resolve().parent.parent / "assets" / "fonts"
GRID = 1000  # shapes sit on a 1000-unit grid: whole numbers, short files
WEIGHT = 13  # macOS draws text slightly heavier than shapes; this outline gives that weight back
TEXT = re.compile(
    r'<text x="([-\d.]+)" y="([-\d.]+)" font-size="([\d.]+)" fill="([^"]+)"( font-weight="600")?( text-anchor="end")?'
    r'(?: letter-spacing="([-\d.]+)")?>([^<]*)</text>'
)


class PathPen(BasePen):
    """Write a glyph as a compact relative path, y pointing down."""

    def __init__(self, glyphs, scale):
        super().__init__(glyphs)
        self.scale, self.out, self.last = scale, [], (0, 0)

    def point(self, p):
        return round(p[0] * self.scale), round(-p[1] * self.scale)

    def step(self, p):
        x, y = p[0] - self.last[0], p[1] - self.last[1]
        return f"{x}{'' if y < 0 else ' '}{y}"

    def add(self, command, *points):
        points = [self.point(p) for p in points]
        self.out.append(command + " ".join(self.step(p) for p in points))
        self.last = points[-1]

    def _moveTo(self, p):
        self.last = self.point(p)
        self.out.append(f"M{self.last[0]} {self.last[1]}")

    def _lineTo(self, p):
        self.add("l", p)

    def _curveToOne(self, a, b, c):
        self.add("c", a, b, c)

    def _qCurveToOne(self, a, b):
        self.add("q", a, b)

    def _closePath(self):
        self.out.append("z")


class Face:
    def __init__(self, weight):
        font = TTFont(FONTS / f"Inter-{weight}.woff2")
        font.flavor = None  # HarfBuzz reads the unpacked font
        data = io.BytesIO()
        font.save(data)
        self.glyphs, self.names = font.getGlyphSet(), font.getGlyphOrder()
        self.units = font["head"].unitsPerEm
        self.shaper = hb.Font(hb.Face(data.getvalue()))
        self.paths = {}

    def path(self, glyph):
        if glyph not in self.paths:
            pen = PathPen(self.glyphs, GRID / self.units)
            self.glyphs[self.names[glyph]].draw(pen)
            self.paths[glyph] = "".join(pen.out)
        return self.paths[glyph]


FACES = {"400": Face(400), "600": Face(600)}


def convert(name, svg):
    used = {}
    left, _, width, height = map(float, re.search(r'viewBox="([^"]+)"', svg)[1].split())

    def shapes(match):
        x, y, size = map(float, match.group(1, 2, 3))
        weight, words = "600" if match[5] else "400", html.unescape(match[8])
        face, spacing, scale = FACES[weight], float(match[7] or 0), size / GRID
        buffer = hb.Buffer()
        buffer.add_str(words)
        buffer.guess_segment_properties()
        hb.shape(face.shaper, buffer, {"kern": True, "calt": True})
        pen, out = 0, []
        for info, position in zip(buffer.glyph_infos, buffer.glyph_positions):
            if info.codepoint == 0:
                sys.exit(f"{name}: the font has no letter for {words[info.cluster]!r} in {words!r}")
            if face.path(info.codepoint):
                key = used.setdefault((weight, info.codepoint), f"g{len(used)}")
                out.append(f'<use href="#{key}" x="{round(pen)}"/>')
            pen += position.x_advance * GRID / face.units + spacing / scale
        if match[6]:
            x -= pen * scale
        if x < left - 0.5 or x + pen * scale > left + width + 0.5 or y + size * 0.24 > height:
            sys.exit(f"{name}: too long for its picture, please shorten: {words!r}")
        fill = match[4]
        return (
            f'<g fill="{fill}" stroke="{fill}" stroke-width="{WEIGHT}" transform="translate({x:.2f} {y:g}) scale({scale:g})">'
            f'{"".join(out)}</g>'
        )

    svg = TEXT.sub(shapes, svg)
    if "<text" in svg:
        sys.exit(f"{name}: some text was not converted")
    letters = "".join(f'<path id="{key}" d="{FACES[weight].path(glyph)}"/>' for (weight, glyph), key in used.items())
    return svg.replace("</style>", f"</style><defs>{letters}</defs>", 1).replace("<style></style>", "")


json.dump({name: convert(name, svg) for name, svg in json.load(sys.stdin).items()}, sys.stdout)
