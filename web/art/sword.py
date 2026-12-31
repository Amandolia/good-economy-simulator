#!/usr/bin/env python3
"""Draws the Dragonslayer, Guts' sword, as sword.svg. bake.mjs then turns that into the picture the page shows.

What makes it his, checked against Miura's drawings: a slab about five times as long as it is wide, broad pale ground
edges around a nearly black middle, no crossguard but a riveted half-round plate with a chain link sitting on the
blade, a grip wound in pale cloth, and a pommel that flares out.

Steps: 1. outlines  2. ink on the blade  3. the plate and link  4. grip and pommel  5. put it together with an iron texture.
The random numbers start from a fixed seed, so running it again draws the same sword.

Run: python3 sword.py > sword.svg && node bake.mjs
"""
import random

R = random.Random(11)
INK, BONE = "#080706", "#f4ecdb"


def stroke(x, y, dx, dy, w, color=INK, o=1.0):
    """One pen stroke: a thin sliver that starts thick and runs out to a point, like a real nib."""
    k = (dx * dx + dy * dy) ** .5 or 1
    nx, ny = -dy / k * w / 2, dx / k * w / 2
    return f'<path d="M{x + nx:.1f} {y + ny:.1f}L{x + dx:.1f} {y + dy:.1f}L{x - nx:.1f} {y - ny:.1f}Z" fill="{color}" opacity="{o:.2f}"/>'


def rivet(x, y, r=4.5):
    """A round rivet head, lit from above."""
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="#8d8578" stroke="{INK}" stroke-width="2"/><circle cx="{x - 1}" cy="{y - 1.4}" r="{r * .35:.1f}" fill="{BONE}"/>'


# 1. Outlines. The corners at the hilt sweep back a little; the end is two straight cuts. A few small nicks only.
blade = "M352 8L640 9L645 13L650 9L1010 11L1014 15L1020 11L1366 13L1486 111L1366 209L1122 211L1117 206L1111 211L804 212L799 208L793 212L352 214L372 170V52Z"
flat = "M372 54L1338 56L1408 111L1338 166L372 168Z"

# 2. Ink on the blade. The middle is worked almost black; the ground edges stay light with sparse, fine lines.
dark, edges = [], []
for _ in range(1500):                                               # short grain, all leaning one way
    x, y = R.uniform(374, 1395), R.uniform(56, 165)
    dark.append(stroke(x, y, R.uniform(5, 15), -R.uniform(3, 9), R.uniform(.9, 1.9), o=R.uniform(.35, .8)))
for _ in range(420):                                                # flecks of light in it
    x, y = R.uniform(480, 1390), 60 + 95 * R.random() ** 1.3
    dark.append(stroke(x, y, R.uniform(5, 14), -R.uniform(3, 8), R.uniform(.7, 1.4), BONE, R.uniform(.12, .4)))
for x in range(374, 1345, 4):                                       # heavier along both grind lines
    dark += [stroke(x, 56, R.uniform(3, 8), R.uniform(8, 24), 2.4, o=.8), stroke(x, 166, R.uniform(3, 10), -R.uniform(10, 34), 2.6, o=.85)]
for x in range(356, 1370, 9):                                       # the lower edge turns from the light
    edges.append(stroke(x + R.uniform(-3, 3), 212, R.uniform(5, 10), -R.uniform(7, 26), 1.9, o=.6))
    if R.random() < .45:
        edges.append(stroke(x, 53, R.uniform(4, 8), -R.uniform(5, 16), 1.5, o=.5))
for i in range(22):                                                 # and so does the lower cut of the point
    edges.append(stroke(1370 + i * 5, 205 - i * 4, 3, -R.uniform(12, 24), 2, o=.6))
for _ in range(46):                                                 # small pits and scratches along the edges
    x, y = R.uniform(400, 1350), R.choice([R.uniform(16, 48), R.uniform(176, 204)])
    edges.append(stroke(x, y, R.uniform(6, 46), R.uniform(-5, 5), 1.5, o=R.uniform(.45, .85)))
for x in range(470, 1330, 95):                                      # the dents Miura puts down the grind lines
    edges += [f'<circle cx="{x + R.uniform(-20, 20):.0f}" cy="{y}" r="2.6" fill="{INK}"/>' for y in (45, 178)]
shade = "".join(stroke(376, 58 + i * 3.6, 120 + R.uniform(-15, 60), R.uniform(-2, 2), 4, o=.8) for i in range(30))

# 3. The half-round plate: raised rim, cracked face, a chain link, and the riveted bar it is bolted to.
rim, face = "M378 29A104 82 0 0 1 378 193Z", "M382 47A84 64 0 0 1 382 175Z"
fink = "".join(stroke(384 + i * 5.2, 172 - (i / 15) ** 3 * 44, R.uniform(2, 6), -R.uniform(12, 30), 2.4, o=.8) for i in range(15))
fink += f'<path d="M398 62l12 14-3 9 13 9M447 84l-12 7-2 11M400 160l14-12 10 3 9-10M424 60l-6 9" fill="none" stroke="{INK}" stroke-width="2"/>'
link = ""
for w, c in ((16, INK), (10, "#b5ada0")):
    link += f'<rect x="404" y="84" width="30" height="54" rx="15" fill="none" stroke="{c}" stroke-width="{w}"/>'
link += f'<path d="M401 104V99A18 18 0 0 1 419 81" fill="none" stroke="{BONE}" stroke-width="3"/>'
link += f'<path d="M384 102H410Q419 111 410 120H384Z" fill="#8f877a" stroke="{INK}" stroke-width="3"/><path d="M386 105.5H409" stroke="{BONE}" stroke-width="2.5" opacity=".7"/>'
bar = "M350 24H386V198H350L344 180V42Z"
bink = "".join(stroke(385, y, -R.uniform(8, 18), R.uniform(-1, 1), 2.4, o=.75) for y in range(30, 196, 5))
bink += "".join(f'<path d="M343 {y}H387" stroke="{INK}" stroke-width="3"/>' for y in (48, 60, 162, 174))
bink += "".join(rivet(364, y) for y in (36, 76, 146, 186))

# 4. The grip: pale cloth wound over itself, then an iron collar at the plate and the flared pommel.
wrap = []
for x in range(92, 318, 17):
    j = R.uniform(-1.6, 1.6)
    wrap.append(f'<path d="M{x} {129 + j:.1f}L{x + 13} {93 + j:.1f}Q{x + 24} {90 + j:.1f} {x + 32} {94 + j:.1f}L{x + 19} {130 + j:.1f}Q{x + 9} {133 + j:.1f} {x} {129 + j:.1f}Z" fill="url(#cloth)" stroke="{INK}" stroke-width="2.2"/>')
    wrap += [stroke(x + 4 + k * 4, 130 + j, 4, -R.uniform(8, 18), 1.6, o=.7) for k in range(4)]
collar = "M314 88H344V134H314L308 128V94Z"
pommel = "M30 76L52 72L98 94V128L52 150L30 146L22 134V88Z"
pink = "".join(stroke(32 + i * 7, 147 - max(0, i - 3) * 3, 4, -R.uniform(12, 28), 2.6, o=.8) for i in range(9))
cink = "".join(stroke(312 + i * 5, 133, 2, -R.uniform(10, 20), 2.2, o=.8) for i in range(7))

# 5. Everything together. Iron parts go through the "forged" filter, which lights a bit of noise like a beaten surface.
line = f'fill="none" stroke="{INK}" stroke-width="3.5" stroke-linejoin="round"'
print(f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1500 222">
<defs>
<linearGradient id="steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9e6df"/><stop offset=".22" stop-color="#a5a29c"/><stop offset=".78" stop-color="#96938d"/><stop offset="1" stop-color="#55534f"/></linearGradient>
<linearGradient id="flat" x1="0" y1="0" x2="1" y2=".08"><stop offset="0" stop-color="#1d1b18"/><stop offset=".35" stop-color="#4a4640"/><stop offset=".55" stop-color="#2e2b27"/><stop offset=".8" stop-color="#57524a"/><stop offset="1" stop-color="#37342f"/></linearGradient>
<linearGradient id="iron" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9c0af"/><stop offset=".45" stop-color="#81796c"/><stop offset="1" stop-color="#35312b"/></linearGradient>
<linearGradient id="cloth" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6eedd"/><stop offset=".5" stop-color="#cfc5b1"/><stop offset="1" stop-color="#766d5e"/></linearGradient>
<filter id="forged" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency=".02 .06" numOctaves="4" seed="4" result="n"/>
<feDiffuseLighting in="n" surfaceScale="4" diffuseConstant="1.2" lighting-color="#fff" result="l"><feDistantLight azimuth="255" elevation="60"/></feDiffuseLighting>
<feBlend in="SourceGraphic" in2="l" mode="multiply" result="m"/><feComposite in="m" in2="SourceGraphic" operator="in"/></filter>
<filter id="ground" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency=".006 .16" numOctaves="3" seed="9" result="n"/>
<feDiffuseLighting in="n" surfaceScale="2.2" diffuseConstant="1.15" lighting-color="#fff" result="l"><feDistantLight azimuth="265" elevation="62"/></feDiffuseLighting>
<feBlend in="SourceGraphic" in2="l" mode="multiply" result="m"/><feComposite in="m" in2="SourceGraphic" operator="in"/></filter>
<linearGradient id="sheen" x1="0" y1="0" x2="1" y2=".1"><stop offset=".25" stop-color="#000" stop-opacity=".3"/><stop offset=".42" stop-color="#fff" stop-opacity=".3"/><stop offset=".52" stop-color="#000" stop-opacity=".12"/><stop offset=".74" stop-color="#fff" stop-opacity=".38"/><stop offset=".86" stop-color="#000" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity=".35"/></linearGradient>
<clipPath id="b"><path d="{blade}"/></clipPath><clipPath id="f"><path d="{flat}"/></clipPath><clipPath id="p"><path d="{pommel}"/></clipPath><clipPath id="d"><path d="{face}"/></clipPath>
</defs>
<g filter="url(#ground)"><path d="{blade}" fill="url(#steel)"/></g><path d="{blade}" fill="url(#sheen)"/><path d="{flat}" fill="url(#flat)"/>
<g clip-path="url(#b)">{"".join(edges)}<path d="M1408 111L1486 111L1366 209L1338 166Z" fill="{INK}" opacity=".28"/><path d="M1338 56L1366 13M1338 166L1366 209M1408 111H1486" stroke="{INK}" stroke-width="2" opacity=".75"/></g>
<g clip-path="url(#f)">{"".join(dark)}{shade}</g>
<path d="{flat}" {line}/><path d="M480 51.500H1340L1412 109" fill="none" stroke="{BONE}" stroke-width="2.2"/><g clip-path="url(#b)"><path d="M352 12L1366 16L1482 111" fill="none" stroke="#fffaf0" stroke-width="5"/></g><path d="{blade}" {line}/>
<g filter="url(#forged)"><path d="{rim}" fill="url(#iron)"/></g><path d="{rim}" {line}/><path d="M384 34A98 76 0 0 1 470 92" fill="none" stroke="{BONE}" stroke-width="3.5" opacity=".85"/>
<g filter="url(#forged)"><path d="{face}" fill="url(#iron)"/></g><g clip-path="url(#d)">{fink}<path d="M382 47A84 64 0 0 1 466 111" fill="none" stroke="{INK}" stroke-width="12" opacity=".45"/></g><path d="{face}" {line}/>
{link}
<g filter="url(#forged)"><path d="{bar}" fill="url(#iron)"/></g>{bink}<path d="{bar}" {line}/><path d="M351 27H384" stroke="{BONE}" stroke-width="3" opacity=".8"/>
{"".join(wrap)}
<g filter="url(#forged)"><path d="{collar}{pommel}" fill="url(#iron)"/></g>{cink}<g clip-path="url(#p)">{pink}</g><path d="M52 72V150M52 111H98" stroke="{INK}" stroke-width="2.5"/>
<path d="M32 79L52 75L94 95M314 91H342" fill="none" stroke="{BONE}" stroke-width="3" opacity=".85"/><path d="{collar}{pommel}" {line}/>
</svg>''')
