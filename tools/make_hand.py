"""Models the gloved left hand and sleeve as a signed distance field and writes public/models/hand.glb.
Units: centimetres. x right, y up, z towards the player (the rifle points to -z). Run: python tools/make_hand.py"""
import numpy as np, trimesh, fast_simplification, sys
from skimage import measure
from scipy.ndimage import map_coordinates, gaussian_filter
out = sys.argv[1] if len(sys.argv) > 1 else 'public/models/hand.glb'
rng = np.random.default_rng(4)
V = lambda *a: np.array(a, float)
def cap(P, a, b, ra, rb):  # tapered capsule
    ab = b - a; t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(P - a - t[:, None] * ab, axis=1) - (ra + (rb - ra) * t)
def ell(P, c, r, R=np.eye(3)):
    q = (P - c) @ R / r; k = np.linalg.norm(q, axis=1); return (k - 1) * min(r)
def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
noise_vol = gaussian_filter(rng.standard_normal((48, 48, 48)), 1.2, mode='wrap'); noise_vol /= noise_vol.std()
def noise(P, f): return map_coordinates(noise_vol, ((P * f) % 48).T, order=1, mode='grid-wrap')

# The handguard is a 4.4 wide, 4.6 tall block centred on x=0, y=0; the hand holds z=-9..1.
fingers = []
for i, z in enumerate([-7.6, -5.4, -3.2, -1.1]):
    r = [1.02, 1.08, 1.05, .93][i]; reach = [.1, .5, .35, -.35][i]
    fingers.append(([V(-1.8, -4.1, z + .5), V(2.0, -3.9, z), V(3.55, -1.3, z - .15), V(3.05, 1.15 + reach, z - .3)], r))
thumb = [V(-3.4, -2.6, -1.2), V(-3.75, .3, -3.6), V(-3.1, 2.0, -6.3)]
wrist, elbow = V(-6.4, -5.4, 5.2), V(-24, -15.5, 25)
ax = (elbow - wrist) / np.linalg.norm(elbow - wrist)

def field(P):
    palm = ell(P, V(-1.9, -4.5, -3.2), V(3.7, 2.0, 5.2)); palm = smin(palm, ell(P, V(-3.6, -3.4, -1.0), V(2.0, 2.7, 4.0)), 1.6)
    d = smin(palm, cap(P, V(-3.4, -4.4, 0), wrist, 2.7, 2.65), 2.0)
    for pts, r in fingers:
        f = np.full(len(P), 1e9)
        for j in range(3): f = smin(f, cap(P, pts[j], pts[j + 1], r * (1 - .05 * j), r * (.95 - .05 * j)), .25)
        for j in (1, 2): f = smin(f, np.linalg.norm(P - pts[j], axis=1) - r * 1.1, .35)   # knuckles
        seam = np.abs(((P - pts[2]) @ (pts[3] - pts[2])) / np.linalg.norm(pts[3] - pts[2]) - .4); f += .07 * np.exp(-(seam / .13) ** 2)
        d = smin(d, f, .38)
    t = smin(cap(P, thumb[0], thumb[1], 1.35, 1.12), cap(P, thumb[1], thumb[2], 1.12, .95), .3); d = smin(d, t, .8)
    s = (P - wrist) @ ax; radial = np.linalg.norm(P - wrist - s[:, None] * ax, axis=1)
    d += .05 * np.exp(-((s + .2) / .25) ** 2) * (s < 3)
    strap = np.maximum(np.abs(s - .9) - .75, radial - 2.95) ; d = smin(d, strap, .12)
    d += .045 * noise(P, 1.1) + .02 * noise(P, 3.1)                                   # leather creases
    wr = .10 * np.sin(s * 1.15 + 2.2 * noise(P, .13)) * np.exp(-((s - 6) / 6) ** 2)       # sleeve folds
    sleeve = np.maximum(radial - (3.15 + .085 * np.clip(s, 0, 40)) - wr - .05 * noise(P, .4), np.maximum(2.1 - s, s - 30))
    cuff = np.maximum(np.abs(s - 2.9) - .8, radial - 3.62)
    return d, smin(sleeve, 1e9 * np.ones(len(P)), .1), cuff

def mesh(which, lo, hi, step, faces):
    g = [np.arange(l, h, step) for l, h in zip(lo, hi)]; X = np.stack(np.meshgrid(*g, indexing='ij'), -1); sh = X.shape[:3]
    X = X.reshape(-1, 3); D = np.concatenate([field(c)[which] for c in np.array_split(X, max(1, len(X) // 400000))]).reshape(sh)
    D = gaussian_filter(D, .6); v, f, _, _ = measure.marching_cubes(D, 0, spacing=(step,) * 3); v = v + np.array(lo)
    v, f = fast_simplification.simplify(v.astype(np.float32), f[:, ::-1].astype(np.int32), target_count=faces)
    m = trimesh.Trimesh(v, f, process=True); m = max(m.split(only_watertight=False), key=lambda q: len(q.faces))
    if m.volume < 0: m.invert()
    return m
def paint(m, fn):
    n = m.vertex_normals; c = np.clip(fn(np.asarray(m.vertices), n), 0, 1) ** 2.2  # glTF vertex colours are linear
    m.visual = trimesh.visual.ColorVisuals(m, vertex_colors=np.c_[(c * 255).astype(np.uint8), np.full(len(c), 255, np.uint8)]); return m
def glove(P, n):
    base = np.tile(V(.33, .37, .42), (len(P), 1)); a, b = noise(P, .55), noise(P + 9, .8)
    base[a > .35] = V(.47, .52, .57); base[b > .75] = V(.20, .23, .28)
    base *= (1 + .10 * noise(P, 4))[:, None]; base *= (.62 + .38 * np.clip(n[:, 1] * .5 + .6, 0, 1))[:, None]
    return base
def fabric(P, n): return np.tile(V(1, 1, 1), (len(P), 1)) * (.84 + .05 * noise(P, 3))[:, None] * (.6 + .4 * np.clip(n[:, 1] * .5 + .6, 0, 1))[:, None]
if __name__ == '__main__':
    s = trimesh.Scene()
    s.add_geometry(paint(mesh(0, (-11, -10, -11), (6, 5, 10), .17, 15000), glove), node_name='glove', geom_name='glove')
    s.add_geometry(paint(mesh(1, (-32, -22, 0), (-1, 1, 36), .3, 6000), fabric), node_name='sleeve', geom_name='sleeve')
    s.add_geometry(paint(mesh(2, (-15, -13, 0), (-1, 0, 16), .2, 2500), fabric), node_name='cuff', geom_name='cuff')
    open(out, 'wb').write(s.export(file_type='glb', include_normals=True)); print({k: len(g.faces) for k, g in s.geometry.items()}, [g.bounds.round(1).tolist() for g in s.geometry.values()])
