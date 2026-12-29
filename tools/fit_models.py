"""Fits the published recognition models to phones: one picture at a time, the input size the game uses, and weights marked as
constants so the runtime can optimise them. The weights themselves are untouched. Needs only Python.
  python3 tools/fit_models.py <in.onnx> <out.onnx> 1,3,256,128
body.onnx: osnet_x0_25_msmt17.onnx, huggingface.co/kornia/osnet (MIT), 1,3,256,128
face.onnx: face_recognition_sface_2021dec_int8.onnx, github.com/opencv/opencv_zoo (Apache 2.0), 1,3,112,112
facefinder.onnx: face_detection_yunet_2023mar.onnx, github.com/opencv/opencv_zoo (MIT), 1,3,160,160"""
import sys
def varint(b, p):
    r = s = 0
    while True:
        c = b[p]; p += 1; r |= (c & 127) << s; s += 7
        if c < 128: return r, p
def enc(n):
    o = bytearray()
    while n > 127: o.append(n & 127 | 128); n >>= 7
    o.append(n); return bytes(o)
def fields(b):
    p = 0; out = []
    while p < len(b):
        k, p = varint(b, p); w = k & 7
        if w == 0: v, p = varint(b, p)
        elif w == 2: n, p = varint(b, p); v = b[p:p + n]; p += n
        else: n = 8 if w == 1 else 4; v = b[p:p + n]; p += n
        out.append((k >> 3, w, v))
    return out
def pack(fs): return b''.join(enc(f << 3 | w) + (enc(v) if w == 0 else (enc(len(v)) + v if w == 2 else v)) for f, w, v in fs)
def first(fs, n): return next((v for f, _, v in fs if f == n), None)
def value(name, elem, dims):
    t = [(1, 0, elem)] + ([(2, 2, pack([(1, 2, pack([(1, 0, d)])) for d in dims]))] if dims else [])
    return pack([(1, 2, name), (2, 2, pack([(1, 2, pack(t))]))])
src, dst, shape = sys.argv[1], sys.argv[2], [int(x) for x in sys.argv[3].split(',')]
model = fields(open(src, 'rb').read()); graph = fields(first(model, 7))
weights = {first(fields(v), 8) for f, _, v in graph if f == 5}; out = []
for f, w, v in graph:
    if f == 13: continue # shapes noted for the old size
    if f in (11, 12):
        name = first(fields(v), 1)
        if f == 11 and name in weights: continue
        v = value(name, 1, shape if f == 11 else None)
    out.append((f, w, v))
open(dst, 'wb').write(pack([(f, w, pack(out) if f == 7 else v) for f, w, v in model]))
