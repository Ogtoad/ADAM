"""The backdrop of the spool theme (ui/themes/spool.css): a sun-bleached oil painting. Strokes
are laid along a flow field, each with its own direction; bristle streaks are smeared along each
stroke, a faint impasto light, then bleached (desaturated, lifted, milky)
and toned dark enough on the reading side for pale text.

usage: python3 -I dev/spool-paint.py <palette> <out.png> [seed], palette rose (the default) or
olive; then save it as WebP (quality 72) and embed it in spool.css as that palette's
--glass-fields. Needs numpy and Pillow."""
import sys, math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 1600, 1000
PALETTES = {
    # colours of the paint before bleaching, darkest first; light: where the light sits (x, y in 0..1)
    'rose': dict(paint=[(38, 30, 30), (62, 44, 44), (104, 68, 70), (132, 104, 98), (120, 100, 74), (66, 70, 80), (150, 132, 122)],
                 light=(0.74, 0.72), bleach=(196, 184, 172), tint=(1.0, 0.97, 0.95)),
    'olive': dict(paint=[(34, 34, 26), (56, 56, 36), (88, 84, 48), (112, 108, 68), (70, 86, 84), (134, 132, 102), (150, 164, 160)],
                  light=(0.62, 0.42), bleach=(190, 188, 168), tint=(0.98, 1.0, 0.93)),
}


def smooth_noise(rng, cells_x, cells_y, w=W, h=H):
    small = Image.fromarray(rng.random((cells_y, cells_x)).astype(np.float32), 'F')
    return np.asarray(small.resize((w, h), Image.BICUBIC), dtype=np.float32)


def sample(a, x, y):
    """Bilinear sample of a (H, W[, C]) at float coordinates, clamped."""
    x = np.clip(x, 0, W - 1.001); y = np.clip(y, 0, H - 1.001)
    x0 = x.astype(np.int32); y0 = y.astype(np.int32); fx = x - x0; fy = y - y0
    if a.ndim == 3: fx = fx[..., None]; fy = fy[..., None]
    return (a[y0, x0] * (1 - fx) * (1 - fy) + a[y0, x0 + 1] * fx * (1 - fy)
            + a[y0 + 1, x0] * (1 - fx) * fy + a[y0 + 1, x0 + 1] * fx * fy)


def lic(field, vx, vy, steps=14, step=1.6):
    """Line integral convolution: each pixel averages `field` along the flow through it."""
    ys, xs = np.mgrid[0:H, 0:W].astype(np.float32)
    total = field.astype(np.float32).copy(); weight = 1.0
    for direction in (1, -1):
        x = xs.copy(); y = ys.copy()
        for i in range(steps):
            u = sample(vx, x, y); v = sample(vy, x, y)
            x += direction * u * step; y += direction * v * step
            w = 1 - i / steps
            total += sample(field, x, y) * w; weight += w
    return total / weight


def paint(name, seed=7):
    p = PALETTES[name]
    rng = np.random.default_rng(seed)
    # the flow: mostly a shallow diagonal, turning slowly, with a few swirls
    angle = -0.35 + (smooth_noise(rng, 5, 4) - 0.5) * 2.2 + (smooth_noise(rng, 14, 9) - 0.5) * 0.7
    vx = np.cos(angle).astype(np.float32); vy = np.sin(angle).astype(np.float32)
    # the colour under the paint: which paint where (low-frequency), brighter towards the light
    lx, ly = p['light']
    ys, xs = np.mgrid[0:H, 0:W].astype(np.float32)
    d = np.sqrt(((xs / W - lx) * 1.3) ** 2 + (ys / H - ly) ** 2)
    light = np.clip(1 - d / 0.9, 0, 1) ** 1.1
    pick = np.clip(light * 0.75 + (smooth_noise(rng, 6, 4) - 0.5) * 0.7 + (smooth_noise(rng, 16, 10) - 0.5) * 0.35, 0, 0.999)
    paints = np.array(p['paint'], dtype=np.float32)
    # strokes: each a soft-ended band along the flow, coloured from where it starts, laid in passes
    canvas = Image.new('RGB', (W, H), tuple(int(c) for c in paints[1]))
    draw = ImageDraw.Draw(canvas, 'RGBA')
    # each stroke's own direction, as (cos 2a, sin 2a) so opposite directions agree; the last stroke wins
    dir_c = Image.fromarray(np.cos(2 * angle).astype(np.float32), 'F'); dir_s = Image.fromarray(np.sin(2 * angle).astype(np.float32), 'F')
    draw_c = ImageDraw.Draw(dir_c); draw_s = ImageDraw.Draw(dir_s)
    for width_range, count, alpha in (((90, 190), 260, 230), ((40, 90), 700, 215), ((16, 40), 1300, 190)):
        for _ in range(count):
            cx, cy = rng.random() * W, rng.random() * H
            k = pick[int(cy), int(cx)] * (len(paints) - 1)
            k = int(np.clip(round(k + rng.normal(0, 0.55)), 0, len(paints) - 1))
            colour = paints[k] * (0.9 + rng.random() * 0.2)
            a = angle[int(cy), int(cx)] + rng.normal(0, 0.22)
            length = rng.uniform(1.8, 3.8) * rng.uniform(*width_range)
            width = rng.uniform(*width_range)
            # a slightly curved band: a few segments that follow the flow
            pts_l, pts_r = [], []
            x, y = cx - math.cos(a) * length / 2, cy - math.sin(a) * length / 2
            segments = 6
            for s in range(segments + 1):
                t = s / segments
                taper = math.sin(math.pi * (0.05 + 0.9 * t)) ** 0.5
                ia, ja = int(np.clip(y, 0, H - 1)), int(np.clip(x, 0, W - 1))
                b = a + (angle[ia, ja] - angle[int(cy), int(cx)]) * 0.35
                nx, ny = -math.sin(b), math.cos(b)
                pts_l.append((x + nx * width / 2 * taper, y + ny * width / 2 * taper))
                pts_r.append((x - nx * width / 2 * taper, y - ny * width / 2 * taper))
                x += math.cos(b) * length / segments; y += math.sin(b) * length / segments
            shape = pts_l + pts_r[::-1]
            draw.polygon(shape, fill=tuple(int(c) for c in np.clip(colour, 0, 255)) + (alpha,))
            draw_c.polygon(shape, fill=float(math.cos(2 * a))); draw_s.polygon(shape, fill=float(math.sin(2 * a)))
    img = np.asarray(canvas, dtype=np.float32) / 255
    # the strokes' directions back to vectors: bristles turn where one stroke meets another
    c2 = np.asarray(dir_c, dtype=np.float32); s2 = np.asarray(dir_s, dtype=np.float32)
    half = np.arctan2(s2, c2) / 2
    vx = np.cos(half).astype(np.float32); vy = np.sin(half).astype(np.float32)
    # bristles: coarse noise smeared along each stroke becomes its streaks
    grain = np.asarray(Image.fromarray(rng.random((H // 2, W // 2)).astype(np.float32), 'F').resize((W, H), Image.NEAREST), dtype=np.float32)
    bristle = lic(grain, vx, vy, steps=12, step=1.5)
    bristle = (bristle - bristle.mean()) / (bristle.std() + 1e-6)
    # soften the stroke edges along the flow, a little
    img = np.stack([lic(img[..., c], vx, vy, steps=3, step=1.0) for c in range(3)], -1)
    img *= (1 + bristle[..., None] * 0.055)
    # impasto: a raking light on a height made of the bristles and the paint's value
    height = (bristle * 0.35 + img.mean(-1) * 5).astype(np.float32)
    for _ in range(2):
        height = (height + np.roll(height, 1, 0) + np.roll(height, -1, 0) + np.roll(height, 1, 1) + np.roll(height, -1, 1)) / 5
    gy, gx = np.gradient(height)
    shade = np.clip(-(gx * 0.7 + gy * 0.7) * 0.6, -0.12, 0.12)
    img += shade[..., None] * 0.5
    # sun bleach: half the colour gone, the darks lifted towards a chalky warm pale, contrast down
    grey = img.mean(-1, keepdims=True)
    img = grey + (img - grey) * 0.38
    pale = np.array(p['bleach'], dtype=np.float32) / 255
    img = img * 0.62 + pale * 0.38 * (0.5 + img.mean(-1, keepdims=True))
    img = (img - img.mean()) * 0.6 + img.mean()
    img *= np.array(p['tint'], dtype=np.float32)
    # tone: dark where text is read (the left), the light where it falls
    reading = np.clip(1 - xs / (W * 0.55), 0, 1) ** 1.2
    tone = 0.33 + 0.27 * light - 0.10 * reading
    img = img * tone[..., None] / max(img.mean(), 1e-3) * 0.5
    return Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8), 'RGB')


if __name__ == '__main__':
    name, out = sys.argv[1], sys.argv[2]
    seed = int(sys.argv[3]) if len(sys.argv) > 3 else 7
    image = paint(name, seed)
    image.save(out)
    a = np.asarray(image).astype(np.float32)
    print(name, 'mean', a.mean(axis=(0, 1)).round(1), 'left third max lum', a[:, : W // 3].mean(-1).max().round(1), 'p95', np.percentile(a.mean(-1), 95).round(1))
