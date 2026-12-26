"""Models the rival on the title screen: a player in a cap, aiming their phone at you. Writes public/models/rival.glb. Units: centimetres."""
import sys, os; sys.path.insert(0, os.path.dirname(__file__)); sys.argv = sys.argv[:1] + ['/dev/null']
import numpy as np, trimesh
from make_hand import cap, ell, smin, noise, V, measure, gaussian_filter, fast_simplification, paint
P0 = dict(shoulderL=V(-17, 143, 0), shoulderR=V(17, 143, 0), elbowL=V(-25, 123, 17), elbowR=V(25, 123, 17), handL=V(-9.5, 151, 33), handR=V(9.5, 151, 33))
def parts(P):
    x = P.copy(); x[:, 2] *= 1.0
    torso = ell(P, V(0, 125, -1), V(17.5, 27, 11.5)); torso = smin(torso, ell(P, V(0, 100, 0), V(15.5, 17, 11)), 9); torso = smin(torso, cap(P, P0['shoulderL'], P0['shoulderR'], 6.2, 6.2), 6)
    for s in 'LR': torso = smin(torso, cap(P, P0['shoulder' + s], P0['shoulder' + s] * .45 + P0['elbow' + s] * .55, 6.6, 6.4), 3)
    torso = np.maximum(torso, 91 - P[:, 1]) + .5 * noise(P, .09)
    skin = cap(P, V(0, 144, 0), V(0, 160, 2), 5.0, 4.6); skin = smin(skin, ell(P, V(0, 168, 4), V(7.4, 11.2, 9.0)), 2.5); skin = smin(skin, ell(P, V(0, 166.5, 13.2), V(1.3, 2.4, 2)), 1.4)
    for sx, s in ((-1, 'L'), (1, 'R')):
        a, e, h = P0['shoulder' + s], P0['elbow' + s], P0['hand' + s]
        skin = np.minimum(skin, smin(cap(P, a, e, 5, 4.4), cap(P, e, h, 4.3, 3), 1.5)); skin = smin(skin, ell(P, h + V(0, 0, 2), V(3.4, 5, 4)), 1.5)
        skin = np.minimum(skin, ell(P, V(sx * 7.7, 167, 3), V(1.5, 3, 2.2)))
    hat = np.maximum(ell(P, V(0, 171.5, 3), V(8.7, 9.6, 10.4)), 171.5 - P[:, 1]); q = P - V(0, 172.2, 12); brim = np.maximum(np.sqrt((q[:, 0] / 1.0) ** 2 + (q[:, 2] / 1.25) ** 2) - 8, np.abs(q[:, 1] + .012 * q[:, 0] ** 2) - .7); hat = smin(hat, brim, .8)
    legs = ell(P, V(0, 93, 0), V(15.8, 12, 11.2))
    for sx in (-1, 1): legs = smin(legs, smin(cap(P, V(sx * 8, 88, 0), V(sx * 10, 48, 3), 8.6, 6.4), cap(P, V(sx * 10, 48, 3), V(sx * 11, 11, 0), 6.6, 5.4), 3), 4)
    legs += .6 * noise(P, .11)
    shoes = 1e9 * np.ones(len(P))
    for sx in (-1, 1): shoes = np.minimum(shoes, np.maximum(ell(P, V(sx * 12, 4, 5), V(5.4, 7.4, 14)), -P[:, 1]))
    return [torso, skin, hat, legs, shoes]
def grid(i, lo, hi, step, n):
    g = [np.arange(l, h, step) for l, h in zip(lo, hi)]; X = np.stack(np.meshgrid(*g, indexing='ij'), -1); sh = X.shape[:3]
    D = np.concatenate([parts(c)[i] for c in np.array_split(X.reshape(-1, 3), 12)]).reshape(sh); D = gaussian_filter(D, .5)
    v, f, _, _ = measure.marching_cubes(D, 0, spacing=(step,) * 3); v += np.array(lo); v, f = fast_simplification.simplify(v.astype(np.float32), f[:, ::-1].astype(np.int32), target_count=n)
    m = trimesh.Trimesh(v, f, process=True)
    if m.volume < 0: m.invert()
    return m
def tone(c): return lambda P, n: np.tile(V(*c), (len(P), 1)) * (.66 + .34 * np.clip(n[:, 1] * .5 + .6, 0, 1))[:, None]
s = trimesh.Scene()
for i, (name, lo, hi, st, n, c) in enumerate([('shirt', (-34, 88, -16), (34, 154, 24), .9, 4500, (.13, .15, .19)), ('skin', (-34, 112, -12), (34, 184, 46), .8, 6000, (.78, .55, .42)), ('hat', (-13, 168, -12), (13, 186, 28), .5, 2500, (.92, .30, .24)),
        ('legs', (-24, 6, -16), (24, 106, 16), .9, 4500, (.24, .31, .42)), ('shoes', (-22, -2, -14), (22, 14, 24), .7, 2500, (.93, .94, .95))]):
    s.add_geometry(paint(grid(i, lo, hi, st, n), tone(c)), node_name=name, geom_name=name)
phone = trimesh.creation.box((18, 9, 1)); phone.apply_translation((0, 153, 37)); s.add_geometry(paint(phone, tone((.06, .07, .09))), node_name='phone', geom_name='phone')
lens = trimesh.creation.cylinder(1.1, .5); lens.apply_translation((6.4, 155, 37.7)); s.add_geometry(paint(lens, tone((.55, .85, .9))), node_name='lens', geom_name='lens')
open('public/models/rival.glb', 'wb').write(s.export(file_type='glb', include_normals=True)); print('rival', {k: len(g.faces) for k, g in s.geometry.items()})
