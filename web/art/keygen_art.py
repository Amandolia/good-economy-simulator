"""Draws the splash pictures for keygen.exe: three original late-90s anime-style pin-ups in the chunky, few-colour,
cel-shaded and inked look of Japanese PC art from that time. None is a copy of a real character, and all three are adults.

  city.png   a DJ in headphones and a jacket in front of a city at dusk
  beach.png  a girl in a bikini on a beach at sunset
  pool.png   a girl in a bikini and sunglasses by a pool at midday

How it works:
  1. paint the background with smooth shapes at 6x size (so edges come out clean)
  2. paint the figure on her own clear sheet from smooth curved parts, shade each part, ink the edges between
     parts, tilt her a little for a livelier pose, and lay her on the background
  3. shrink the lot to 240 x 230 pixels
  4. squeeze it into that scene's twenty or so colours, using a checker pattern (ordered dither) to fake in-between shades
  5. save src/assets/keygen/<scene>.png

Run from web/:  python3 art/keygen_art.py [output folder]   (needs Pillow), then build the page.
"""
from PIL import Image, ImageChops, ImageDraw, ImageFilter
import math, random, sys

W, H, S = 240, 230, 4          # final size, and how much bigger the painting is than the final picture
INK = '#140a1e'


def rgb(h):
    """'#rrggbb' as three numbers."""
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def P(pts):
    """Scales a list of points from picture units up to painting units."""
    return [(x * S, y * S) for x, y in pts]


def box(cx, cy, rx, ry):
    """The bounding box of an ellipse, in painting units."""
    return [(cx - rx) * S, (cy - ry) * S, (cx + rx) * S, (cy + ry) * S]


def sky(d, stops, until):
    """Fills the canvas top to bottom with a blend through the given colour stops, reaching the last one at row `until`."""
    for y in range(H * S):
        t = min(1, y / (until * S))
        for (a, ca), (b, cb) in zip(stops, stops[1:]):
            if a <= t <= b:
                k = (t - a) / (b - a); ca, cb = rgb(ca), rgb(cb)
                d.line([(0, y), (W * S, y)], fill=tuple(round(ca[i] + (cb[i] - ca[i]) * k) for i in range(3)))


def curve(pts, steps=14):
    """A smooth closed outline through the given points (a Catmull-Rom spline), as a list of many short corners."""
    out, n = [], len(pts)
    for i in range(n):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]
        for k in range(steps):
            t = k / steps
            out.append(tuple(.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t ** 3) for j in (0, 1)))
    return out


class Sheet:
    """A clear sheet a figure is painted on, part by part. It remembers which part owns each pixel, which buys two
    things flat polygons can't do: shading that stays inside its part, and an ink line wherever two parts meet."""
    def __init__(self, w, h):
        self.size = (w * S, h * S); self.im = Image.new('RGB', self.size); self.ids = Image.new('L', self.size, 0); self.masks = {}; self.n = 0
        self.pen = 1              # set this to thin or thicken the lines drawn next
        self.move = lambda p: p   # set this to slide or squeeze everything drawn next (used to fit the body under the head)

    def _mask(self, pts, smooth):
        m = Image.new('L', self.size, 0); ImageDraw.Draw(m).polygon(P([self.move(p) for p in (curve(pts) if smooth else pts)]), fill=255); return m

    def part(self, name, pts, colour, smooth=True):
        """A new body part: a filled shape that will get its own outline."""
        m = self._mask(pts, smooth); self.n += 1
        self.im.paste(colour, (0, 0), m); self.ids.paste(self.n * 9, (0, 0), m); self.masks[name] = m

    def tone(self, name, pts, colour, smooth=True):
        """Shading or a detail on a part already drawn: the shape is cut to that part's edge, and gets no outline."""
        m = ImageChops.multiply(self._mask(pts, smooth), self.masks[name]); self.im.paste(colour, (0, 0), m)

    def stroke(self, pts, colour, width=1.0, smooth=False):
        """A drawn line (a strand of hair, a string, a crease)."""
        ImageDraw.Draw(self.im).line(P([self.move(p) for p in (curve(pts)[:-14] if smooth else pts)]), fill=colour, width=max(1, round(width * self.pen * S)), joint='curve')

    def done(self, ink):
        """Inks every edge between parts, and returns the figure with everything around it clear."""
        edge = ImageChops.difference(self.ids.filter(ImageFilter.MaxFilter(3)), self.ids.filter(ImageFilter.MinFilter(3))).point(lambda v: 255 if v else 0)
        edge = edge.filter(ImageFilter.MaxFilter(2 * (S // 2) + 1))
        self.im.paste(ink, (0, 0), edge)
        alpha = ImageChops.lighter(self.ids.point(lambda v: 255 if v else 0), edge)
        out = self.im.convert('RGBA'); out.putalpha(alpha); return out


def eye(sh, cx, cy, sx, side, look):
    """One eye, painted onto the face. sx squeezes the far eye narrower; side is -1 when the outer corner is on the
    left. Built the way the style demands: heavy upper lash with a flick, tall two-tone iris, big and small highlight."""
    X = lambda dx: cx + dx * sx * side
    ink, lo, mid, hi = look['ink'], look['eye_lo'], look['eye'], look['eye_hi']
    sh.tone('face', [(X(-12), cy + 2), (X(-9), cy - 8), (X(0), cy - 12), (X(10), cy - 9), (X(13), cy + 1), (X(9), cy + 10), (X(-1), cy + 12), (X(-9), cy + 9)], '#ffffff')
    ir = lambda rx, ry, oy=0: [(X(-1) + rx * sx * c, cy + 1 + oy + ry * s_) for c, s_ in ((1, 0), (.7, .7), (0, 1), (-.7, .7), (-1, 0), (-.7, -.7), (0, -1), (.7, -.7))]
    sh.tone('face', ir(8.6, 11.6), mid); sh.tone('face', ir(8.6, 8, -5), lo); sh.tone('face', ir(5.6, 3.6, 7), hi); sh.tone('face', ir(3.4, 5), ink)
    sh.tone('face', [(X(-16), cy - 1), (X(-12), cy - 11), (X(-1), cy - 16.5), (X(11), cy - 13), (X(17), cy - 4), (X(22), cy - 9), (X(19), cy), (X(13), cy - 5.5), (X(9), cy - 9), (X(0), cy - 11.6), (X(-9), cy - 7.6), (X(-12), cy - 1)], ink)
    hx = cx - 4.6 * sx                                                       # the light comes from the same side for both eyes
    sh.tone('face', [(hx + 3.4 * sx * c, cy - 5 + 4 * s_) for c, s_ in ((1, 0), (0, 1), (-1, 0), (0, -1))], '#ffffff')
    sh.tone('face', [(cx + 4 * sx + 1.7 * c, cy + 6.5 + 1.7 * s_) for c, s_ in ((1, 0), (0, 1), (-1, 0), (0, -1))], '#ffffff')
    sh.stroke([(X(-5), cy + 13.4), (X(2), cy + 14), (X(9), cy + 12.4)], look['shade_lo'], .9)                     # lower lid
    sh.stroke([(X(-10), cy - 17), (X(0), cy - 20.5), (X(12), cy - 17.5)], look['shade'], .9)                      # crease of the eyelid
    sh.stroke([(X(-12), cy - 25), (X(0), cy - 29), (X(15), cy - 25.5)], look['hair_lo'], 1.5)                     # eyebrow


def figure(look):
    """Step 2: one woman from the hips up, posed, on a clear sheet. `look` picks her colours, haircut, clothes and
    extras. Painted back to front: raised arm, back hair, other arm, body, clothes, neck, face, front hair, extras."""
    sh = Sheet(240, 300)
    # The head was designed large; this shrinks it, tips it a few degrees and sets its chin on top of the neck.
    ca, sa = math.cos(math.radians(look.get('nod', -6))), math.sin(math.radians(look.get('nod', -6)))
    HEAD = lambda p: (117 + ((p[0] - 92) * ca - (p[1] - 154) * sa) * .66, 86 + ((p[0] - 92) * sa + (p[1] - 154) * ca) * .66)
    skin, shade, hair, hair_lo, hair_hi, ink = (look[k] for k in ('skin', 'shade', 'hair', 'hair_lo', 'hair_hi', 'ink'))

    # The raised arm goes down first, so its hand ends up hidden behind the hair.
    sleeve = look['top'] if look['wear'] == 'jacket' else skin
    sh.part('armB1', [(146, 100), (160, 112), (176, 96), (192, 74), (180, 62), (164, 80)], sleeve)                          # upper arm, up to the elbow
    sh.part('armB2', [(180, 62), (192, 74), (186, 52), (170, 34), (156, 30), (160, 44)], sleeve)                            # forearm, back to the head
    sh.tone('armB1', [(152, 106), (160, 112), (176, 96), (192, 74), (188, 70), (172, 90)], look['top_lo'] if look['wear'] == 'jacket' else look['shade'])
    # Back hair.
    sh.move, sh.pen = HEAD, .72
    if look['cut'] == 'long':
        sh.part('back', [(34, 100), (40, 58), (62, 30), (100, 16), (140, 26), (164, 60), (172, 104), (180, 170), (190, 240), (184, 300), (150, 300), (140, 200), (62, 200), (54, 300), (22, 300), (20, 230), (28, 160)], hair)
        sh.tone('back', [(60, 150), (150, 150), (150, 300), (130, 300), (128, 200), (70, 200), (66, 300), (50, 300)], hair_lo, False)
    elif look['cut'] == 'pony':
        sh.part('tail', [(150, 34), (176, 14), (200, 30), (208, 80), (200, 150), (188, 200), (186, 150), (178, 100), (164, 62)], hair)
        sh.tone('tail', [(176, 60), (196, 60), (204, 110), (196, 170), (188, 200), (186, 150), (182, 100)], hair_lo)
        sh.part('back', [(36, 100), (40, 60), (60, 30), (100, 16), (140, 26), (164, 60), (168, 100), (160, 130), (140, 140), (60, 140), (42, 128)], hair)
    else:
        sh.part('back', [(34, 100), (40, 60), (60, 30), (100, 16), (140, 26), (164, 60), (172, 100), (170, 140), (156, 168), (140, 152), (64, 152), (48, 166), (34, 140)], hair)
        sh.tone('back', [(40, 132), (170, 128), (160, 172), (44, 172)], hair_lo, False)

    # Body, from the hips up, standing with her weight on one leg: one hand on her hip, the other arm raised behind
    # her head. The hands themselves are tucked out of sight (behind the hip, behind the hair), as pin-up art often did.
    sh.move, sh.pen = (lambda p: p), 1
    hi = look['skin_hi']
    sleeve = look['top'] if look['wear'] == 'jacket' else skin
    sh.part('armA', [(72, 106), (90, 112), (86, 136), (75, 162), (84, 184), (88, 202), (76, 206), (62, 184), (56, 158), (64, 132)], sleeve)   # one bent arm: down to the elbow, back in to the hip
    sh.tone('armA', [(72, 106), (78, 108), (70, 134), (63, 158), (70, 184), (80, 204), (76, 206), (62, 184), (56, 158), (64, 132)], look['top_lo'] if look['wear'] == 'jacket' else shade)
    sh.part('torso', [(106, 98), (90, 102), (80, 112), (83, 132), (84, 152), (91, 178), (82, 204), (78, 244), (82, 300), (156, 300), (164, 244), (163, 204),
                      (148, 176), (155, 148), (156, 126), (157, 108), (144, 100), (128, 96)], skin)
    sh.tone('torso', [(90, 102), (80, 112), (83, 132), (84, 152), (91, 178), (82, 204), (78, 244), (82, 300), (94, 300), (92, 244), (97, 206), (103, 178), (95, 150), (93, 126), (96, 106)], shade)   # her far side, in shade
    sh.tone('torso', [(150, 108), (154, 112), (153, 140), (149, 142)], hi); sh.tone('torso', [(152, 212), (158, 216), (158, 246), (153, 250)], hi)   # light catching the near shoulder and hip
    sh.stroke([(96, 106), (110, 110)], shade, 1); sh.stroke([(126, 108), (142, 106)], shade, 1)                              # collarbones
    sh.stroke([(119, 166), (120, 186)], shade, 1); sh.tone('torso', [(118, 192), (121, 192), (121, 197), (118, 197)], look['shade_lo'], False)   # the line of the stomach, and the navel
    top, lo = look['top'], look['top_lo']
    if look['wear'] == 'jacket':
        # A cropped top and shorts, with an open jacket hanging at her sides.
        sh.part('crop', [(86, 124), (100, 118), (120, 124), (140, 116), (156, 122), (156, 152), (120, 160), (86, 154)], '#ffffff')
        sh.tone('crop', [(86, 146), (120, 152), (156, 144), (156, 152), (120, 160), (86, 154)], '#c9cbe0'); sh.tone('crop', [(98, 132), (142, 130), (142, 138), (98, 140)], look['trim'], False)
        sh.part('shorts', [(81, 208), (120, 216), (164, 206), (166, 300), (80, 300)], look['hair_lo']); sh.tone('shorts', [(81, 208), (120, 216), (164, 206), (164, 214), (120, 224), (81, 216)], look['trim'])
        sh.part('flapA', [(88, 102), (80, 112), (82, 150), (88, 200), (100, 206), (98, 150), (102, 104)], top); sh.tone('flapA', [(88, 102), (80, 112), (82, 150), (88, 200), (92, 200), (88, 150), (90, 108)], lo)
        sh.part('flapB', [(140, 100), (157, 108), (156, 150), (160, 204), (148, 208), (144, 150), (136, 104)], top)
    else:
        sh.stroke([(98, 128), (110, 100)], top, 1.4); sh.stroke([(138, 124), (126, 98)], top, 1.4)                            # halter strings
        sh.stroke([(84, 150), (156, 146)], top, 1.4)                                                                       # the band across
        sh.part('cupA', [(86, 150), (92, 136), (100, 126), (112, 138), (118, 152), (110, 162), (92, 162)], top)
        sh.part('cupB', [(122, 150), (128, 136), (138, 122), (150, 134), (157, 148), (150, 160), (130, 162)], top)
        sh.tone('cupA', [(86, 152), (118, 153), (110, 166), (90, 166)], lo); sh.tone('cupB', [(122, 151), (157, 149), (152, 166), (128, 166)], lo)
        sh.tone('cupA', [(98, 132), (102, 134), (100, 142), (96, 140)], hi); sh.tone('cupB', [(136, 128), (141, 131), (139, 139), (134, 136)], hi)
        sh.tone('torso', [(117, 132), (122, 130), (122, 150), (118, 152)], shade)                                          # a soft shadow between
        sh.tone('torso', [(88, 164), (112, 166), (118, 160), (124, 166), (152, 164), (150, 170), (122, 173), (116, 173), (90, 170)], shade)   # and under the top
        sh.part('bottom', [(81, 212), (100, 222), (120, 226), (142, 222), (164, 210), (162, 226), (132, 258), (122, 268), (112, 258), (82, 230)], top)
        sh.tone('bottom', [(81, 212), (100, 222), (120, 226), (142, 222), (164, 210), (164, 217), (142, 229), (120, 233), (100, 229), (81, 219)], lo, False)
        for bx in (80, 165): sh.part(f'bow{bx}', [(bx - 6, 206), (bx, 211), (bx + 6, 205), (bx + 5, 218), (bx, 214), (bx - 5, 219)], top, False)
        sh.stroke([(122, 268), (122, 300)], look['shade_lo'], 1.1)                                                         # where the thighs meet
    sh.part('neck', [(107, 78), (127, 76), (129, 99), (118, 104), (107, 100)], skin)
    sh.tone('neck', [(104, 76), (130, 74), (129, 88), (116, 94), (106, 92)], shade)
    sh.move, sh.pen = HEAD, .72

    # Face: a soft egg shape, wider at the near cheek, with the chin a little off-centre because the head is turned.
    sh.part('face', [(62, 72), (57, 96), (60, 118), (68, 136), (80, 149), (92, 154), (106, 150), (124, 137), (137, 116), (141, 92), (136, 68), (100, 50)], skin)
    sh.tone('face', [(62, 72), (57, 96), (60, 118), (68, 136), (80, 149), (92, 154), (84, 140), (72, 122), (68, 98), (72, 74)], shade)   # shade down the far cheek
    sh.tone('face', [(56, 50), (146, 50), (148, 84), (138, 74), (128, 86), (116, 72), (104, 86), (92, 72), (82, 88), (72, 76), (62, 90)], shade, False)  # the fringe's shadow on the forehead
    eye(sh, 74, 106, .74, -1, look); eye(sh, 113, 105, 1, 1, look)
    for x0 in (62, 66, 70): sh.stroke([(x0, 127), (x0 + 3, 122)], look['blush'], .9)                                        # blush, hatched the 90s way
    for x0 in (118, 122, 126): sh.stroke([(x0, 127), (x0 + 3, 122)], look['blush'], .9)
    sh.stroke([(88, 121), (86, 126), (89, 127)], look['shade_lo'], .9)                                                      # nose: a tick of shadow
    if look['mouth'] == 'open':
        sh.tone('face', [(84, 136), (92, 138), (101, 135), (98, 143), (92, 146), (87, 143)], look['lip']); sh.tone('face', [(88, 142), (92, 141), (97, 142), (93, 146)], look['blush'])
    else:
        sh.stroke([(84, 137), (89, 140), (94, 139), (101, 136)], look['lip'], 1.3)

    # Front hair: a lock down each side of the face, then the fringe, cut into spikes, with strands and the shine band.
    sh.part('lockR', [(136, 62), (150, 86), (154, 122), (148, 152), (140, 166), (140, 134), (136, 100)], hair)
    sh.tone('lockR', [(146, 100), (156, 100), (150, 152), (140, 166), (142, 134)], hair_lo)
    sh.part('lockL', [(62, 70), (52, 96), (52, 128), (60, 150), (64, 124), (64, 98)], hair)
    sh.tone('lockL', [(50, 100), (58, 100), (60, 150), (52, 128)], hair_lo)
    sh.part('fringe', [(60, 96), (50, 86), (52, 60), (68, 38), (104, 28), (136, 40), (150, 64), (150, 92), (143, 82), (137, 98), (128, 78), (121, 97), (110, 74), (101, 95), (92, 72), (83, 92), (75, 74), (68, 94), (63, 80)], hair, False)
    for tip in ((137, 98), (121, 97), (101, 95), (83, 92), (68, 94)): sh.stroke([(108, 32), ((108 + tip[0]) / 2 + (tip[0] - 108) * .16, 54), tip], hair_lo, .8, True)
    sh.tone('fringe', [(58, 62), (66, 52), (74, 58), (84, 47), (94, 55), (106, 44), (118, 54), (130, 46), (140, 58), (146, 54), (148, 64),
                       (140, 66), (130, 56), (118, 64), (106, 54), (94, 65), (84, 57), (74, 68), (66, 62), (58, 70)], hair_hi, False)
    sh.tone('back', [(60, 30), (100, 16), (140, 26), (150, 36), (104, 24), (64, 40)], hair_hi)

    # Extras.
    if look['extra'] == 'phones':
        sh.part('band', [(40, 96), (44, 50), (70, 20), (104, 10), (138, 18), (162, 50), (166, 96), (156, 96), (152, 56), (134, 30), (104, 22), (74, 32), (52, 58), (50, 96)], '#c9cbe0')
        sh.part('cupA', [(150, 84), (164, 80), (172, 100), (170, 124), (158, 134), (148, 122), (146, 100)], '#c9cbe0'); sh.tone('cupA', [(154, 94), (164, 92), (166, 112), (158, 122), (152, 112)], look['trim'])
        sh.part('cupB', [(36, 88), (48, 86), (52, 106), (48, 128), (38, 126), (32, 106)], '#c9cbe0'); sh.tone('cupB', [(38, 96), (46, 96), (46, 118), (40, 118)], look['trim'])
    elif look['extra'] == 'flower':
        for i, (dx, dy) in enumerate(((0, -9), (8.6, -2.8), (5.3, 7.3), (-5.3, 7.3), (-8.6, -2.8))): sh.part(f'petal{i}', [(148 + dx + 6.4 * c, 62 + dy + 6.4 * s_) for c, s_ in ((1, 0), (0, 1), (-1, 0), (0, -1))], '#ffffff')
        sh.part('bud', [(148 + 4.4 * c, 62 + 4.4 * s_) for c, s_ in ((1, 0), (0, 1), (-1, 0), (0, -1))], look['trim'])
    else:
        sh.part('lensL', [(62, 40), (72, 30), (92, 30), (96, 42), (86, 50), (68, 50)], ink); sh.part('lensR', [(104, 40), (110, 28), (134, 30), (142, 40), (134, 50), (112, 50)], ink)
        sh.stroke([(68, 36), (84, 34)], '#ffffff', 1.2); sh.stroke([(112, 34), (128, 34)], '#ffffff', 1.2); sh.stroke([(96, 38), (104, 38)], ink, 2)
    sh.move, sh.pen = (lambda p: p), 1
    return sh.done(ink)


def city(d, rnd):
    """Background 1: dusk, a low sun, and a skyline with a few lit windows."""
    sky(d, [(0, '#140a2e'), (.35, '#5b1f7a'), (.6, '#c2327f'), (.8, '#ff9a4a'), (1, '#ffe08a')], 150)
    for _ in range(90):
        x, y = rnd.uniform(0, W), rnd.uniform(0, 60); d.rectangle([x * S, y * S, (x + .8) * S, (y + .8) * S], fill='#ffffff')
    d.ellipse(box(176, 92, 30, 30), fill='#ffe08a'); d.ellipse(box(176, 92, 24, 24), fill='#fff6d0')
    x = 0
    while x < W:
        w, top = rnd.randint(9, 18), rnd.randint(86, 140)
        d.rectangle([x * S, top * S, (x + w) * S, H * S], fill='#1c0d38')
        for wy in range(top + 3, H, 5):
            for wx in range(x + 2, x + w - 1, 3):
                if rnd.random() < .3: d.rectangle([wx * S, wy * S, (wx + 1.2) * S, (wy + 2) * S], fill=rnd.choice(['#ffe08a', '#ff9a4a', '#ff5fa2']))
        x += w + 1


def beach(d, rnd):
    """Background 2: sunset over the sea, sand in front, a palm leaning in from the right."""
    sky(d, [(0, '#5b2a8c'), (.4, '#e0508c'), (.75, '#ffa05a'), (1, '#ffe08a')], 118)
    d.ellipse(box(150, 118, 30, 30), fill='#fff1b8')
    d.rectangle([0, 118 * S, W * S, 160 * S], fill='#1f8f9a')
    for y in range(120, 160, 4):                                                # sun glints and wave lines on the water
        for _ in range(9):
            x, w = rnd.uniform(0, W), rnd.uniform(4, 16); d.rectangle([x * S, y * S, (x + w) * S, (y + 1) * S], fill='#7fe0d8' if abs(x - 150) > 34 else '#fff1b8')
    d.polygon(P([(0, 160), (W, 154), (W, H), (0, H)]), fill='#ffd9a0'); d.polygon(P([(0, 160), (W, 154), (W, 158), (0, 165)]), fill='#ffffff')
    d.line(P([(232, 200), (222, 130), (204, 72)]), fill='#2a1238', width=6 * S, joint='curve')
    for tip in ((160, 58), (170, 96), (198, 30), (236, 40), (240, 84), (176, 44)):  # palm fronds: thin dark blades from the crown
        d.polygon(P([(204, 72), ((204 + tip[0]) / 2 + 2, (72 + tip[1]) / 2 - 12), tip, ((204 + tip[0]) / 2, (72 + tip[1]) / 2 + 4)]), fill='#2a1238')


def pool(d, rnd):
    """Background 3: a hot blue sky with clouds, a striped parasol, and a pool with a tiled edge."""
    sky(d, [(0, '#2f6fd8'), (1, '#9fd4ff')], 110)
    for cx, cy, r in ((40, 30, 16), (60, 26, 20), (84, 32, 14), (196, 60, 14), (214, 56, 18)): d.ellipse(box(cx, cy, r * 1.5, r * .7), fill='#ffffff')
    d.rectangle([0, 110 * S, W * S, H * S], fill='#22b8c8')
    for y in range(116, H, 9):                                                   # ripples
        for x in range(-10, W, 26):
            o = (y * 7) % 26; d.arc([(x + o) * S, (y - 3) * S, (x + o + 22) * S, (y + 5) * S], 200, 340, fill='#bff6ff', width=S)
    d.rectangle([0, 104 * S, W * S, 112 * S], fill='#ffffff')
    for x in range(0, W, 12): d.line([(x * S, 104 * S), (x * S, 112 * S)], fill='#9fb4d8', width=S // 2)
    d.line(P([(196, 20), (196, 108)]), fill='#f4f4ff', width=2 * S)
    for i in range(6): d.pieslice([156 * S, -6 * S, 236 * S, 54 * S], 180 + i * 30, 210 + i * 30, fill='#ff5a8a' if i % 2 else '#ffffff')


# The three pictures: background, where the figure stands and how far she tilts, her look, and the colours it is squeezed into.
SCENES = {
    'city': dict(back=city, at=(-14, 0), tilt=4, size=.84, look=dict(ink='#1a0c34', skin='#ffd9c0', skin_hi='#fff1e6', shade='#e89a9a', shade_lo='#b05a6a', hair='#3550b8', hair_lo='#1b2a6b', hair_hi='#7fa0ff',
                 eye='#2fbf9a', eye_lo='#14605a', eye_hi='#9ff0d0', blush='#f07a8a', lip='#a8324a', cut='long', wear='jacket', top='#c2327f', top_lo='#8a2c5a', trim='#ff5fa2', mouth='smile', extra='phones'),
                 pal=['#1a0c34', '#5b1f7a', '#c2327f', '#ff5fa2', '#ff9a4a', '#ffe08a', '#fff6d0', '#ffffff', '#ffd9c0', '#fff1e6', '#e89a9a', '#b05a6a', '#1b2a6b', '#3550b8', '#7fa0ff', '#2fbf9a', '#14605a', '#9ff0d0', '#c9cbe0', '#8a2c5a', '#f07a8a', '#a8324a']),
    'beach': dict(back=beach, at=(0, 0), tilt=-5, size=.84, look=dict(ink='#3a1040', skin='#ffd9c0', skin_hi='#fff1e6', shade='#f4a09a', shade_lo='#c8607a', hair='#ff6fa8', hair_lo='#c03a78', hair_hi='#ffc4dc',
                  eye='#f08a2a', eye_lo='#8a3a1e', eye_hi='#ffd060', blush='#f4708a', lip='#b8284e', cut='bob', wear='bikini', top='#1fb8a8', top_lo='#12787a', trim='#ffd23c', mouth='open', extra='flower'),
                  pal=['#3a1040', '#2a1238', '#5b2a8c', '#c03a78', '#ff6fa8', '#ffc4dc', '#f4a09a', '#c8607a', '#ffd9c0', '#fff1e6', '#ffa05a', '#ffe08a', '#fff1b8', '#ffffff', '#12787a', '#1fb8a8', '#7fe0d8', '#8a3a1e', '#f08a2a', '#ffd060', '#f4708a', '#b8284e', '#e0508c', '#ffd23c']),
    'pool': dict(back=pool, at=(30, 0), tilt=4, size=.84, look=dict(ink='#22102e', skin='#eab084', skin_hi='#f8cfa8', shade='#c47a58', shade_lo='#8a4a3a', hair='#6a34a0', hair_lo='#3a1a5c', hair_hi='#b488e8',
                 eye='#3a8ae0', eye_lo='#1a3a8a', eye_hi='#a0dcff', blush='#d8604a', lip='#b82a3a', cut='pony', wear='bikini', top='#ffd23c', top_lo='#e08a1e', trim='#ffffff', mouth='smile', extra='shades'),
                 pal=['#22102e', '#3a1a5c', '#6a34a0', '#b488e8', '#8a4a3a', '#c47a58', '#eab084', '#f8cfa8', '#ffd23c', '#e08a1e', '#ffffff', '#2f6fd8', '#9fd4ff', '#22b8c8', '#bff6ff', '#ff5a8a', '#b82a3a', '#1a3a8a', '#3a8ae0', '#a0dcff', '#d8604a', '#9fb4d8']),
}


def squeeze(im, palette):
    """Steps 3 and 4: shrink, then map every pixel to the nearest palette colour, nudged by a 4x4 checker pattern."""
    im = im.resize((W, H), Image.LANCZOS)
    bayer = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]
    pal, src, out = [rgb(c) for c in palette], im.load(), Image.new('RGB', (W, H))
    px = out.load()
    for y in range(H):
        for x in range(W):
            n = (bayer[y % 4][x % 4] / 16 - .5) * 30
            c = [v + n for v in src[x, y]]
            px[x, y] = min(pal, key=lambda p: sum((p[i] - c[i]) ** 2 for i in range(3)))
    return out


if __name__ == '__main__':
    folder = sys.argv[1] if len(sys.argv) > 1 else 'src/assets/keygen'
    for name, sc in SCENES.items():
        im = Image.new('RGB', (W * S, H * S)); sc['back'](ImageDraw.Draw(im), random.Random(7))
        fig = figure(sc['look']).rotate(sc['tilt'], resample=Image.BICUBIC, expand=True)
        fig = fig.resize((round(fig.width * sc['size']), round(fig.height * sc['size'])), Image.LANCZOS)
        im.paste(fig, (sc['at'][0] * S, sc['at'][1] * S), fig)
        squeeze(im, sc['pal']).save(f'{folder}/{name}.png'); print('wrote', f'{folder}/{name}.png')
