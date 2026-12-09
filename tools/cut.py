"""Cuts a game's picture sheets into sprites at game size and packs them into the one sheet the game loads.
Run from the game folder:   python3 tools/cut.py . [sheet ...]   (needs pillow, numpy and scipy)

Each sheet has a recipe, art/recipes/<sheet>.json: how it was generated (prompt, refs, model) and how it is cut:
  sheet      the picture in art/src/                names   one per cell, row by row; "-" skips a cell
  cols rows  the grid of cells                      free    true when the cells are not an even grid
  height     game pixels tall: a number for every sprite, or { "default": 24, "bear": 30 } by name or by
             family (bear covers bear-0, bear-1 ...: the first sets the scale, the rest share it).
             art/sizes.json, in the same form, wins over this. The picture is shrunk to give that height.
  f          picture pixels per game pixel, instead of height: a number or { "default": 8, "bear-0": 8.5 }
  colors tol merge dark min_area specks ink      the cutter's settings (defaults below)
  plain      names that get no outline              flat    names allowed a flat side (a wall, a bed of soil)
  mirror     { "new-name": "name" } a sprite flipped left to right
The image model's own pixel grid is fine and not regular, so
it cannot be snapped to. Each sprite is shrunk straight to its size: every game pixel takes the colour most
of its patch of the picture has (dark colours weighted, so eyes and mouths survive), the model's thin
outline is left out of the vote, and a fresh one-pixel outline is drawn round the outside afterwards.
A sprite is every piece of picture whose own middle falls in its cell, so nothing is sliced at a cell line.

Writes art/web/<name>.png (the loose sprites, not shipped), art/atlas.png and art/atlas.js: for each sprite
its place on the sheet, its foot point (the middle of its bottom row of pixels: frames of one character
share a foot line), the recipe it came from and the SHA-256 of its loose picture, so a test can tell when
the sheet is stale.
"""
import hashlib, json, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage

DEFAULTS = dict(cols=4, rows=4, colors=20, tol=40, min_area=400, merge=22, dark=1.6, ink=[44, 28, 36], specks=0, free=False)
LUMA = np.array([0.3, 0.59, 0.11], np.float32)


def per_name(value, name, default=None):
    if isinstance(value, dict):
        return value.get(name, value.get('default', default))
    return default if value is None else value


def cut_sheet(sheet_path, out, recipe, sizes=None):
    """Cuts one sheet. Returns {name: RGBA array}."""
    a = {**DEFAULTS, **recipe}; sizes = sizes or {}
    plain = set(a.get('plain', [])); INK = np.array(a['ink'], np.uint8)
    sheet = Image.open(sheet_path).convert('RGBA')
    im = np.asarray(Image.alpha_composite(Image.new('RGBA', sheet.size, (200, 240, 220, 255)), sheet).convert('RGB')).astype(np.float32)
    H, W, _ = im.shape
    lum = im @ LUMA
    # background: everything near the border colour that the border can reach, plus big enclosed pockets of it
    border = np.concatenate([im[0], im[-1], im[:, 0], im[:, -1]]); bgc = np.median(border, axis=0)
    near = np.sqrt(((im - bgc) ** 2).sum(-1)) < a['tol']
    lab, n = ndimage.label(near)
    edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = np.isin(lab, list(edge)); areas = ndimage.sum(near, lab, range(n + 1))
    for l in range(1, n + 1):
        if l not in edge and areas[l] > 900: bg |= lab == l
    fg = ~bg
    cols, rows = a['cols'], a['rows']; cells = {}
    if a['free']:
        grown = ndimage.binary_dilation(fg, iterations=a['merge']); blob, nb = ndimage.label(grown); by_row = {}
        for i, sl in enumerate(ndimage.find_objects(blob)):
            area = (fg[sl] & (blob[sl] == i + 1)).sum()
            if area >= a['min_area']: by_row.setdefault(int((sl[0].start + sl[0].stop) / 2 / H * rows), []).append(((sl[1].start + sl[1].stop) / 2, sl, area, i + 1))
        for r, items in by_row.items():
            for k, (cx, sl, area, li) in enumerate(sorted(items)[:cols]): cells[r * cols + k] = (sl, area, li)
        blob = np.where(fg, blob, 0)
    else:
        part, npart = ndimage.label(fg, structure=np.ones((3, 3))); blob = np.zeros(fg.shape, int)
        cms = ndimage.center_of_mass(fg, part, range(1, npart + 1)); sizes_ = ndimage.sum(fg, part, range(1, npart + 1))
        owner = np.zeros(npart + 1, int)
        for i, (cy, cx) in enumerate(cms):
            if sizes_[i] >= 6: owner[i + 1] = 1 + int(cy / H * rows) * cols + int(cx / W * cols)
        blob = owner[part]
        for c in range(cols * rows):
            m = blob == c + 1; area = int(m.sum())
            if area < a['min_area']: continue
            ys, xs = np.nonzero(m); cells[c] = ((slice(ys.min(), ys.max() + 1), slice(xs.min(), xs.max() + 1)), area, c + 1)

    # How much to shrink each sprite. A height in game pixels (the size table first, then the recipe) is
    # given for a name or for a family ("bear" covers bear-0, bear-1 ...); the first sprite of the family
    # sets the factor and the rest share it, so a pose with its arms up comes out taller, not smaller.
    # With no height, the recipe's f (picture pixels per game pixel) is used as it stands.
    heights = dict(a['height']) if isinstance(a.get('height'), dict) else ({'default': a['height']} if a.get('height') else {})
    def key_for(name):
        for table in (sizes, heights):
            if name in table: return name, table[name]
            parts = name.split('-')
            for n in range(len(parts) - 1, 0, -1):
                fam = '-'.join(parts[:n])
                if fam in table: return fam, table[fam]
        return ('default', heights['default']) if 'default' in heights else (None, None)
    factor = {}; first = {}
    for c, name in enumerate(a['names']):
        if name in ('-', '_') or c not in cells: continue
        key, tall = key_for(name)
        if tall is None: factor[name] = per_name(a.get('f'), name, 8); continue
        if key == 'default': key = 'default:' + name  # a sheet-wide height is each sprite's own height
        if key not in first:
            sl, _, li = cells[c]; ys = np.nonzero((fg[sl] & (blob[sl] == li)).any(axis=1))[0]
            first[key] = (ys.max() - ys.min() + 1) / max(1, tall - (0 if name in plain else 2))  # the fresh outline adds a pixel top and bottom
        factor[name] = first[key]

    def shrink(name, sl, li):
        y0, y1, x0, x1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        m = fg[y0:y1, x0:x1] & (blob[y0:y1, x0:x1] == li); rgb = im[y0:y1, x0:x1]; L = lum[y0:y1, x0:x1]
        ys, xs = np.nonzero(m); y0b, y1b, x0b, x1b = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        m, rgb, L = m[y0b:y1b, x0b:x1b], rgb[y0b:y1b, x0b:x1b], L[y0b:y1b, x0b:x1b]
        h, w = m.shape
        f = float(factor[name])
        # the model's outline: dark pixels within a couple of its own pixels of the outside
        rim = ndimage.binary_dilation(~np.pad(m, 1), iterations=int(max(3, f * 0.7)))[1:-1, 1:-1]
        outline = m & rim & (L < 85) if name not in plain else np.zeros_like(m)
        inner = m & ~outline
        px = rgb[inner].astype(np.uint8)
        q = Image.fromarray(px.reshape(1, -1, 3)).quantize(a['colors'], method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
        pal = np.array(q.getpalette()[:a['colors'] * 3], np.float32).reshape(-1, 3); idx = np.full(m.shape, -1, int); idx[inner] = np.asarray(q).reshape(-1)
        wt = np.where(pal @ np.array([0.3, 0.59, 0.11]) < 70, a['dark'], 1.0)
        best = None
        for oy in np.arange(0, f, f / 3):
            for ox in np.arange(0, f, f / 3):
                gh, gw = int(np.ceil((h + oy) / f)), int(np.ceil((w + ox) / f)); res = np.zeros((gh, gw, 4), np.uint8); score = 0
                for j in range(gh):
                    ya, yb = int(round(j * f - oy)), int(round((j + 1) * f - oy)); ya2, yb2 = max(ya, 0), min(yb, h)
                    if yb2 <= ya2: continue
                    for i in range(gw):
                        xa, xb = int(round(i * f - ox)), int(round((i + 1) * f - ox)); xa2, xb2 = max(xa, 0), min(xb, w)
                        if xb2 <= xa2: continue
                        cell = idx[ya2:yb2, xa2:xb2]; inn = cell[cell >= 0]; full = (yb - ya) * (xb - xa)
                        if len(inn) < 0.42 * full: continue
                        votes = np.bincount(inn, minlength=len(pal)) * wt; k = votes.argmax()
                        res[j, i, :3] = pal[k]; res[j, i, 3] = 255; score += votes[k] / votes.sum()
                if best is None or score > best[0]: best = (score, res)
        res = best[1]
        if a['specks']:  # loose bits (a dust line under a foot) go; the biggest piece and anything sizeable stay
            cl, cn = ndimage.label(res[..., 3] > 0, structure=np.ones((3, 3))); cs = ndimage.sum(res[..., 3] > 0, cl, range(1, cn + 1))
            for k in range(cn):
                if cs[k] < a['specks'] and cs[k] < cs.max(): res[cl == k + 1] = 0
        ys, xs = np.nonzero(res[..., 3])
        res = np.pad(res[ys.min():ys.max() + 1, xs.min():xs.max() + 1], ((1, 1), (1, 1), (0, 0)))
        if name not in plain:
            op = res[..., 3] > 0; ring = ndimage.binary_dilation(op, structure=ndimage.generate_binary_structure(2, 1)) & ~op
            res[ring, :3] = INK; res[ring, 3] = 255
        else: res = res[1:-1, 1:-1]
        return res

    done = {}; out = Path(out); out.mkdir(parents=True, exist_ok=True)
    for c, name in enumerate(a['names']):
        if name in ('-', '_'): continue
        if c not in cells: raise ValueError(f'{Path(sheet_path).name}: nothing in cell {c + 1} for "{name}" (the picture has fewer sprites than the recipe names)')
        sl, area, li = cells[c]; done[name] = shrink(name, sl, li)
    for new, old in (a.get('mirror') or {}).items():
        done[new] = done[old][:, ::-1].copy()
    for name, res in done.items():
        Image.fromarray(res, 'RGBA').save(out / f'{name}.png')
    return done


def pack(game, records):
    """art/web/*.png onto one sheet. records: {name: recipe name}. Writes art/atlas.png and art/atlas.js."""
    web = game / 'art' / 'web'; items = []
    for file in sorted(web.glob('*.png')):
        if file.stem.startswith('_'): continue
        items.append((file.stem, Image.open(file).convert('RGBA'), hashlib.sha256(file.read_bytes()).hexdigest()))
    if not items: raise ValueError('no sprites in art/web to pack')
    items.sort(key=lambda it: (-it[1].height, it[0]))
    W = 1024; x = y = 1; row = 0; at = {}
    for name, im, digest in items:
        if im.width + 2 > W: raise ValueError(f'{name} is {im.width} pixels wide: too big for the sheet; make it a picture of its own in src/art.js')
        if x + im.width + 1 > W: x = 1; y += row + 1; row = 0
        alpha = np.asarray(im)[..., 3] > 0; foot = np.nonzero(alpha[-1])[0]
        ax = int(round((foot.min() + foot.max() + 1) / 2)) if len(foot) else im.width // 2
        at[name] = {'at': [x, y, im.width, im.height], 'foot': [ax, im.height], 'recipe': records.get(name), 'sha256': digest}
        x += im.width + 1; row = max(row, im.height)
    sheet = Image.new('RGBA', (W, y + row + 1), (0, 0, 0, 0))
    for name, im, _ in items: sheet.paste(im, tuple(at[name]['at'][:2]))
    sheet.save(game / 'art' / 'atlas.png', optimize=True)
    rows = ',\n'.join(f'  {json.dumps(name)}: {json.dumps(at[name])}' for name in sorted(at))
    body = '{\n "image": "art/atlas.png",\n "size": ' + json.dumps(list(sheet.size)) + ',\n "sprites": {\n' + rows + '\n }\n}'
    (game / 'art' / 'atlas.js').write_text('// Written by tools/cut.py from art/recipes/. Never edited by hand: a test fails if it does not match the pictures.\nexport const SHEET = ' + body + '\n')
    return at, sheet.size


def main(argv):
    game = Path(argv[0]).resolve(); only = set(argv[1:])
    recipes = sorted((game / 'art' / 'recipes').glob('*.json'))
    if not recipes: raise ValueError('no recipes in art/recipes')
    sizes_file = game / 'art' / 'sizes.json'; sizes = json.loads(sizes_file.read_text()) if sizes_file.is_file() else {}
    sizes = {k: v for k, v in sizes.items() if isinstance(v, (int, float))}
    records = {}
    for file in recipes:
        recipe = json.loads(file.read_text())
        for name in list(recipe.get('names', [])) + list((recipe.get('mirror') or {})):
            if name not in ('-', '_'):
                if name in records: raise ValueError(f'"{name}" is in two recipes: {records[name]} and {file.stem}')
                records[name] = file.stem
        if only and file.stem not in only: continue
        if not recipe.get('names'): continue  # a full-screen picture: generated, not cut
        done = cut_sheet(game / 'art' / 'src' / recipe['sheet'], game / 'art' / 'web', recipe, sizes)
        print(f'{file.stem}: ' + ' '.join(f'{n} {r.shape[1]}x{r.shape[0]}' for n, r in done.items()))
    at, size = pack(game, records)
    stray = sorted(n for n in at if at[n]['recipe'] is None)
    if stray: print('NO RECIPE for: ' + ', '.join(stray))
    art_js = game / 'src' / 'art.js'
    if art_js.is_file() and 'export const SHEET = null' in art_js.read_text():
        art_js.write_text(art_js.read_text().replace('export const SHEET = null', "export { SHEET } from '../art/atlas.js'"))
        print('src/art.js now loads the sheet')
    print(f'{len(at)} sprites on one sheet, {size[0]}x{size[1]}, {(game / "art" / "atlas.png").stat().st_size} bytes')
    return 1 if stray else 0


if __name__ == '__main__':
    try: sys.exit(main(sys.argv[1:]))
    except (OSError, ValueError, KeyError) as error:
        print('FAILED ' + str(error)); sys.exit(1)
