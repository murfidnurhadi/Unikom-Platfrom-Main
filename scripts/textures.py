"""Offline desktop KTX2 build. Run from the project root with KTX-Software on PATH."""
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
import sys

sys.path.insert(0, '.cache/texture-tools')
import ispc_texcomp as bc
import numpy as np
from PIL import Image

source = Path('texture-sources')
output = Path('public/textures')
# Decode RGBE with the exact same exposure and half-float rounding as Three.
hdr_reader = """
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js'
import {readFileSync,writeFileSync} from 'node:fs'
const bytes=readFileSync(process.argv[1])
const tex=new HDRLoader().parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length))
writeFileSync(process.argv[2],tex.data)
console.log(tex.width,tex.height)
"""

def encode(pixels, fmt):
    h, w, _ = pixels.shape
    # A partial 4x4 block on the last two mip levels needs border replication.
    if min(w, h) < 4:
        pixels = np.pad(pixels, ((0, max(4-h, 0)), (0, max(4-w, 0)), (0, 0)), 'edge')
    h, w, c = pixels.shape
    raw = bc.RGBASurface(pixels.tobytes(), w, h, w*c*pixels.itemsize)
    if fmt == 'BC6H_UFLOAT_BLOCK':
        data = bc.compress_blocks_bc6h(raw, bc.BC6HEncSettings.from_profile('slow'))
    elif fmt == 'BC5_UNORM_BLOCK':
        data = bc.compress_blocks_bc5(raw)
    else:
        profile = 'slow' if pixels[:, :, 3].min() == 255 else 'alpha_slow'
        data = bc.compress_blocks_bc7(raw, bc.BC7EncSettings.from_profile(profile))
    assert len(data) == w*h
    return data

def mip(pixels):
    # Keep alpha (roughness or AO) and tangent-space XY linear.
    color = pixels.shape[2] == 4
    v = pixels.astype('float32') / 255
    if color:
        rgb = v[:, :, :3]
        rgb[:] = np.where(rgb <= .04045, rgb/12.92, ((rgb+.055)/1.055)**2.4)
    v = .25*(v[::2, ::2]+v[1::2, ::2]+v[::2, 1::2]+v[1::2, 1::2])
    if color:
        rgb = v[:, :, :3]
        rgb[:] = np.where(rgb <= .0031308, rgb*12.92, 1.055*rgb**(1/2.4)-.055)
    return np.rint(v*255).astype('uint8')

def pack(job):
    name, path, mask = job
    with TemporaryDirectory(dir='.cache') as folder:
        root = Path(folder)
        if path.suffix == '.hdr':
            fmt = 'BC6H_UFLOAT_BLOCK'
            result = run(['node', '--input-type=module', '-e', hdr_reader, path, root/'hdr'],
                         check=True, capture_output=True, text=True)
            w, h = map(int, result.stdout.split())
            image = np.fromfile(root/'hdr', dtype='float16').reshape(h, w, 4)
            levels = 1  # Both sky shaders sample LOD 0 explicitly.
        else:
            image = np.array(Image.open(path).convert('RGBA'))
            h, w = image.shape[:2]
            levels = w.bit_length()
            if name.endswith('-normal'):
                fmt = 'BC5_UNORM_BLOCK'
                image = image[:, :, :2]
            else:
                fmt = 'BC7_SRGB_BLOCK'
                if mask:
                    image[:, :, 3] = np.asarray(Image.open(mask).convert('RGB'))[:, :, 1]
        # The previous image loaders used flipY. Compressed blocks cannot be
        # flipped by WebGL's pixel store, so put row zero at the UV origin.
        image = image[::-1]
        files = []
        for i in range(levels):
            if i:
                image = mip(image)
            f = root / str(i)
            f.write_bytes(encode(image, fmt))
            files.append(f)
        dest = output/(name+'.ktx2')
        run(['ktx', 'create', '--raw', '--format', fmt, '--width', str(w), '--height', str(h),
             '--levels', str(levels), '--zstd', '14', '--assign-texcoord-origin', 'bottom-left',
             *files, root/'out.ktx2'], check=True)
        run(['ktx', 'validate', root/'out.ktx2'], check=True)
        (root/'out.ktx2').replace(dest)
        return name, fmt, dest.stat().st_size

def inputs():
    yield 'summer', next(source.glob('kloofendal*.hdr')), None
    yield 'sunrise', next(source.glob('qwantani*.hdr')), None
    for path in sorted((source/'surfaces').glob('*_diff_*.jpg')):
        key = path.name.split('_diff_')[0]
        mask = path.with_name(path.name.replace('_diff_', '_rough_'))
        yield key, path, mask if mask.exists() else None
        if mask.exists():
            yield key+'-normal', path.with_name(path.name.replace('_diff_', '_nor_gl_')), None
    yield 'ballast', source/'rails/Diffuse.jpg', source/'rails/AO.jpg'
    yield 'ballast-normal', source/'rails/nor_gl.jpg', None

if __name__ == '__main__':
    Path('.cache').mkdir(exist_ok=True)
    output.mkdir(exist_ok=True)
    with ProcessPoolExecutor(max_workers=5) as pool:
        for result in pool.map(pack, inputs()):
            print(*result, flush=True)
