#!/usr/bin/env python3
"""A release of this game: a frozen copy in releases/<version>/, and the website built from it.

    python3 kit/tools/release.py graph       what the Cubby page loads, as JSON (no cover or trailer needed)
    python3 kit/tools/release.py payload     the files that are installed, one per line
    python3 kit/tools/release.py prepare     freeze VERSION into releases/<version>/; refuses a version that exists
    python3 kit/tools/release.py build       dist/site, what the host serves; refuses changed bytes with no new version
    python3 kit/tools/release.py check       the same refusals as build, writing nothing
    python3 kit/tools/release.py check-tag --tag v1.2.3

The same file in every game, installed by cubby-kit; what differs is game.toml. Standard library only,
so the host's build can run it. From wonder-patch/tools/release.py.

What is installed is worked out from what the Cubby page loads, never from a list kept by hand:
play.html, every script and stylesheet it names, every module those import, and every file under
audio/ or art/ that a loaded module names. audio/source/ and art/src/ are the makings, never shipped.
The cover and trailer (art/cover.png, art/trailer.webm) ride along as cover.png and trailer.webm.

Optional: with `videos = true` under [release] in game.toml, /arcade/manifest.json also names a promo and a card
video (`promo`, `card`: absolute HTTPS addresses on a CDN, recorded in art/trailer.lock.json and art/cdn.json), and a
release without them is refused. Without that line (the default here) a release needs only the cover and trailer.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import sys
import tempfile
from urllib.parse import quote, urlsplit

sys.dont_write_bytecode = True  # nothing may be added to kit/: a test in every game checks it byte for byte
sys.path.insert(0, str(Path(__file__).resolve().parent))
import cubby_manifest  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SEMVER = re.compile(r'(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)')
MARKER = '.kit-site'
ENTRY = 'play.html'
DISCOVERY = {'cover.png': 'art/cover.png', 'trailer.webm': 'art/trailer.webm'}
ASSET = re.compile(r'''(['"`])((?:audio|art)/[A-Za-z0-9_./-]+\.[A-Za-z0-9]+)\1''')
NOT_SHIPPED = ('audio/source/', 'art/src/')
# The website also serves the browser page and what only it loads: the scripted player and the recorder.
# index.html on the site shows the game in the Cubby Buddy shell (kit/shell/); the shell loads its stylesheet, photographs and
# boot pictures by URL (names chosen in its code), so every picture in kit/shell/assets/ is served too.
SITE_EXTRA = ['index.html', 'kit/bot.js', 'kit/capture.js', 'tests/player.js', 'kit/shell/src/shell.css', 'kit/shell/assets/boot.png', 'kit/shell/assets/boot.webp']
# Most a release may hold, unless game.toml says otherwise under [budget]. 166 files made one game slow to install.
BUDGET = {'files': 120, 'bytes': 40 * 1024 * 1024}
# The sites' videos: made from the trailer, uploaded by hash, named in the stable manifest. Never in the payload.
VIDEOS = ('promo', 'card')
CDN = 'https://media.publit.io/file/'
LOCK, LEDGER = 'art/trailer.lock.json', 'art/cdn.json'


def facts(root=ROOT):
    """game.toml as a dict: flat keys and one level of [tables]; strings, numbers, true/false and flat arrays."""
    text = (root / 'game.toml').read_text()
    try:
        import tomllib
        return tomllib.loads(text)
    except ImportError:
        pass
    out, into = {}, None
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        table = re.fullmatch(r'\[([A-Za-z0-9_.-]+)\]', line)
        if table:
            into = out.setdefault(table.group(1), {})
            continue
        key, _, value = line.partition('=')
        value = re.sub(r'\s+#.*$', '', value.strip()) if not value.strip().startswith('"') else value.strip()
        value = re.sub(r'\btrue\b', 'True', re.sub(r'\bfalse\b', 'False', value)) if not value.startswith('"') else value
        (out if into is None else into)[key.strip().strip('"')] = eval(value, {'__builtins__': {}}, {})  # literals only: no names are defined
    return out


def game_id(root=ROOT):
    value = facts(root).get('id')
    if not isinstance(value, str) or not cubby_manifest.ID.fullmatch(value):
        raise ValueError('game.toml needs an id')
    return value


def legacy_ids(root=ROOT):
    return tuple(facts(root).get('legacy_ids', ()))


def budget(root=ROOT):
    return {**BUDGET, **facts(root).get('budget', {})}


def strip_comments(text):
    return re.sub(r'(^|[^:\'"`\\])//.*$', r'\1', re.sub(r'/\*[\s\S]*?\*/', '', text), flags=re.M)


def graph(root, entry):
    """Every file the page loads, found by reading it: tags in the page, imports in each module, asset names in each module."""
    seen, queue = [], [entry]
    def add(name, base):
        if re.match(r'^(?:[a-z]+:|//|#)', name):
            return
        path = (Path(base).parent / name.split('?')[0].split('#')[0]).as_posix()
        parts = []
        for piece in path.split('/'):
            if piece == '..':
                if not parts:
                    raise ValueError(f'{base} loads a file outside the game: {name}')
                parts.pop()
            elif piece not in ('', '.'):
                parts.append(piece)
        path = '/'.join(parts)
        if path not in seen and path not in queue:
            queue.append(path)
    while queue:
        name = queue.pop(0)
        target = root / name
        if not target.is_file():
            raise ValueError(f'Loaded by the game and not in its folder: {name}')
        seen.append(name)
        if name.endswith('.html'):
            text = re.sub(r'<!--[\s\S]*?-->', '', target.read_text())
            for found in re.findall(r'<(?:script|link|img|audio|video|source)\b[^>]*?\b(?:src|href)="([^"]+)"', text):
                add(found, name)
            for block in re.findall(r'<script\b[^>]*>([\s\S]*?)</script>', text):
                for found in re.findall(r'''\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(?\s*['"]([^'"]+)['"]''', strip_comments(block)):
                    add(found[0] or found[1], name)
        elif name.endswith(('.js', '.mjs')):
            text = strip_comments(target.read_text())
            for found in re.findall(r'''\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(?\s*['"]([^'"]+)['"]''', text):
                add(found[0] or found[1], name)
            for _, asset in ASSET.findall(text):
                if not asset.startswith(NOT_SHIPPED) and (root / asset).is_file() and asset not in seen and asset not in queue:
                    queue.append(asset)
        elif name.endswith('.css'):
            for found in re.findall(r'url\(\s*[\'"]?([^\'")]+)', target.read_text()):
                add(found, name)
    return seen


def payload_names(root=ROOT):
    names = {name: name for name in sorted(graph(root, ENTRY))}
    for name, source in DISCOVERY.items():
        if not (root / source).is_file():
            raise ValueError(f'A release needs {source}')
        names[name] = source
    return names


def site_names(root=ROOT):
    names = set()
    for name in SITE_EXTRA:
        if (root / name).is_file():
            names.update(graph(root, name))
    shell = root / 'kit/shell/assets'
    if shell.is_dir():
        names.update(p.relative_to(root).as_posix() for p in shell.iterdir() if p.suffix in ('.png', '.webp'))
    return sorted(names)


def version(root=ROOT):
    value = (root / 'VERSION').read_text().strip()
    if not SEMVER.fullmatch(value):
        raise ValueError('VERSION must be stable SemVer (major.minor.patch)')
    return value


def check_tag(tag, value):
    if tag != 'v' + value:
        raise ValueError('Tag must exactly match v<VERSION>')
    return value


def read_regular(root, name):
    target = root / name
    cubby_manifest.no_symlinks(root, target)
    if not target.is_file():
        raise ValueError('Expected regular file: ' + name)
    return target.read_bytes()


def payload(root=ROOT):
    return {name: read_regular(root, source) for name, source in payload_names(root).items()}


def over_budget(files, root=ROOT):
    limit = budget(root)
    total = sum(len(data) for data in files.values())
    out = []
    if len(files) > limit['files']:
        out.append(f'{len(files)} files, and the most is {limit["files"]}')
    if total > limit['bytes']:
        out.append(f'{total} bytes, and the most is {limit["bytes"]}')
    return out


def generated(folder, value, the_id):
    return cubby_manifest.generate(folder, the_id, value, ENTRY, 'cover.png', './', attract='trailer.webm')


def read_snapshot(folder, root=ROOT):
    if not SEMVER.fullmatch(folder.name):
        raise ValueError('Invalid retained version')
    cubby_manifest.no_symlinks(folder.parent, folder)
    if {p.name for p in folder.iterdir()} != {'files', 'manifest.json'}:
        raise ValueError('Unexpected snapshot contents')
    raw = read_regular(folder, 'manifest.json')
    loaded = json.loads(raw)
    the_id = loaded.get('id') if isinstance(loaded, dict) and loaded.get('id') in legacy_ids(root) else game_id(root)
    document = cubby_manifest.validate(loaded, the_id, allow_relative=True)
    # Bytes and inventory are checked apart from where the files are served: a retained manifest is
    # the authority on its own URLs and is never written again.
    expected = generated(folder / 'files', folder.name, the_id)
    if set(document['files']) != set(expected['files']):
        raise ValueError('Immutable snapshot inventory changed: ' + folder.name)
    for name, item in expected['files'].items():
        item['url'] = document['files'][name]['url']
    if document != expected or raw != cubby_manifest.encode(document):
        raise ValueError('Immutable snapshot bytes or metadata changed: ' + folder.name)
    return document


def videos(trailer, root=ROOT):
    """The promo and card made from these trailer bytes, as their uploads in art/cdn.json: {kind: {url, served_sha256, served_size, ...}}."""
    if facts(root).get('release', {}).get('videos') is not True:
        return {}
    digest = hashlib.sha256(trailer).hexdigest()
    lock_file, ledger_file = root / LOCK, root / LEDGER
    lock = json.loads(lock_file.read_text()) if lock_file.is_file() else {}
    uploads = json.loads(ledger_file.read_text()).get('uploads', []) if ledger_file.is_file() else []
    out = {}
    for kind in VIDEOS:
        made = lock.get(kind)
        if not isinstance(made, dict) or made.get('trailer') != digest:
            raise ValueError(f'No {kind} made from this release\'s trailer (art/{kind}.mp4 in {LOCK}): run `kit promo`, then `kit release <game> prepare`, which uploads it')
        up = next((u for u in uploads if isinstance(u, dict) and u.get('kind') == kind and u.get('sha256') == made.get('sha256')), None)
        if not up:
            raise ValueError(f'art/{kind}.mp4 is not on the CDN ({LEDGER} has no upload of it): `kit release <game> prepare` uploads it')
        url = up.get('url')
        if (not isinstance(url, str) or not url.startswith(CDN) or not re.fullmatch(r'[a-z0-9-]+\.mp4', url[len(CDN):])
                or not re.fullmatch('[0-9a-f]{64}', str(up.get('served_sha256'))) or type(up.get('served_size')) is not int):
            raise ValueError(f'The {kind} upload in {LEDGER} is not a CDN address with the hash and size that came back')
        cubby_manifest.check_url(url)
        out[kind] = up
    return out


def stable_manifest(document, root=ROOT):
    """The manifest served at /arcade/manifest.json: the current snapshot, with its file-local URLs pointed at /releases/<version>/,
    and `promo` and `card`, the CDN addresses of the videos made from its trailer."""
    result = json.loads(cubby_manifest.encode(document))
    trailer = read_regular(root / 'releases' / document['version'] / 'files', document.get('attract', 'trailer.webm'))
    for kind, up in videos(trailer, root).items():
        result[kind] = up['url']
    for name, item in result['files'].items():
        if not urlsplit(item['url']).scheme:
            if item['url'] not in ('./' + quote(name, safe='/'), quote(name, safe='/')):
                raise ValueError('Immutable relative URL must be file-local')
            item['url'] = '../releases/' + document['version'] + '/' + quote(name, safe='/')
    return cubby_manifest.validate(result, game_id(root), allow_relative=True)


def feed(root=ROOT):
    """The game's own feed, served at /feed.json: one listing, in the shape Cubby's store reads (docs/game-authoring.md).
    A grown-up adds its address under Game feeds, and the game can be installed before it is in any catalog.
    The address is the first hostname in hosting.toml; the words come from game.toml, [listing] for the optional ones."""
    hosting = root / 'hosting.toml'
    # A hostname may carry a path, for a site served under one (a GitHub Pages project site: you.github.io/repo).
    found = re.search(r'^hostnames\s*=\s*\[\s*"([a-z0-9.-]+(?:/[A-Za-z0-9._~-]+)*)"', re.sub(r'#.*$', '', hosting.read_text(), flags=re.M), re.M) if hosting.is_file() else None
    if not found:
        return None
    base = 'https://' + found.group(1) + '/'
    game = facts(root)
    if base == 'https://davidguttman.github.io/cubby-game-starter/' and game_id(root) != 'lantern-path':
        raise ValueError("Set hostnames in hosting.toml to your game's address; this is the sample game's site")
    listing = {'id': game_id(root), 'title': game['title'], 'kind': 'game', 'manifest_url': base + 'arcade/manifest.json',
               'artwork': base + 'discovery/cover.png', 'attract': base + 'discovery/trailer.webm', 'web_url': base}
    for key in ('tagline', 'teaches', 'ages', 'added'):
        value = game.get('listing', {}).get(key)
        if value:
            listing[key] = value
    return (json.dumps([listing], indent=2, sort_keys=True, ensure_ascii=False) + '\n').encode('utf-8')


def prepare(root=ROOT):
    value = version(root)
    releases = root / 'releases'
    cubby_manifest.no_symlinks(root, releases)
    destination = releases / value
    if destination.exists() or destination.is_symlink():
        raise ValueError('Immutable version already exists; bump VERSION, never overwrite')
    files = payload(root)
    over = over_budget(files, root)
    if over:
        raise ValueError('Over the budget: ' + '; '.join(over))
    videos(files['trailer.webm'], root)
    releases.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.prepare-', dir=releases) as temporary:
        stage = Path(temporary) / value
        for name, data in files.items():
            target = stage / 'files' / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        (stage / 'manifest.json').write_bytes(cubby_manifest.encode(generated(stage / 'files', value, game_id(root))))
        stage.rename(destination)
    return destination / 'manifest.json'


def checked(root=ROOT):
    """Every retained snapshot, byte for byte, and the current one against the working files. Returns (documents, snapshot bytes)."""
    value = version(root)
    releases = root / 'releases'
    cubby_manifest.no_symlinks(root, releases)
    if not releases.is_dir():
        raise ValueError('Missing current snapshot: run prepare')
    documents = {}
    for folder in sorted(releases.iterdir()):
        if not folder.is_dir() or folder.is_symlink():
            raise ValueError('Unexpected retained release entry')
        documents[folder.name] = read_snapshot(folder, root)
    if value not in documents:
        raise ValueError('Missing current snapshot: run prepare')
    current = releases / value
    snapshot = {name: read_regular(current / 'files', name) for name in documents[value]['files']}
    now = payload(root)
    if now != snapshot:
        added = sorted(set(now) - set(snapshot)); gone = sorted(set(snapshot) - set(now))
        changed = sorted(name for name in set(now) & set(snapshot) if now[name] != snapshot[name])
        what = '; '.join(part for part in ('changed: ' + ', '.join(changed) if changed else '', 'new: ' + ', '.join(added) if added else '', 'gone: ' + ', '.join(gone) if gone else '') if part)
        raise ValueError(f'Current source differs from immutable snapshot {value} ({what}); bump VERSION and prepare')
    return documents, snapshot


def build(root=ROOT):
    value = version(root)
    releases = root / 'releases'
    documents, snapshot = checked(root)
    current = releases / value
    stable = cubby_manifest.encode(stable_manifest(documents[value], root))
    output = root / 'dist/site'
    cubby_manifest.no_symlinks(root, output)
    if output.exists() and not (output / MARKER).is_file():
        raise ValueError('Refusing to replace unrelated output directory')
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.site-', dir=output.parent) as temporary:
        stage = Path(temporary) / 'site'
        stage.mkdir()
        # The root is the browser page and the game as released. Nothing else of the repository is served.
        for name in site_names(root):
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(read_regular(root, name))
        for name, data in snapshot.items():
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
        for retained in documents:
            target = stage / 'releases' / retained
            shutil.copytree(releases / retained / 'files', target)
            shutil.copyfile(releases / retained / 'manifest.json', target / 'manifest.json')
        (stage / 'discovery').mkdir()
        for name in DISCOVERY:
            shutil.copyfile(current / 'files' / name, stage / 'discovery' / name)
        (stage / 'arcade').mkdir()
        (stage / 'arcade/manifest.json').write_bytes(stable)
        listing = feed(root)
        if listing:
            (stage / 'feed.json').write_bytes(listing)
        (stage / MARKER).write_text('generated\n')
        if output.exists():
            shutil.rmtree(output)
        stage.rename(output)
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('command', choices=['graph', 'payload', 'prepare', 'build', 'check', 'check-tag'])
    parser.add_argument('--tag')
    args = parser.parse_args()
    try:
        if args.command == 'graph':  # what the Cubby page loads, with no cover or trailer needed: for tests before the first release
            names = sorted(graph(ROOT, ENTRY))
            print(json.dumps({'files': names, 'bytes': sum((ROOT / n).stat().st_size for n in names), 'budget': budget(), 'site': site_names(),
                              'released': (ROOT / 'releases' / version()).is_dir()}))
        elif args.command == 'payload':
            files = payload()
            for name in files:
                print(name)
            over = over_budget(files)
            print(f'{len(files)} files, {sum(len(d) for d in files.values())} bytes' + (': OVER THE BUDGET: ' + '; '.join(over) if over else ''), file=sys.stderr)
            if over:
                sys.exit(1)
        elif args.command == 'prepare':
            print(prepare())
        elif args.command == 'build':
            print(build())
        elif args.command == 'check':
            documents, snapshot = checked()
            stable = stable_manifest(documents[version()])
            print(f'{version()}: {len(snapshot)} files match the snapshot; {len(documents)} retained releases intact' + (f'; promo and card on the CDN: {stable["promo"]} {stable["card"]}' if 'promo' in stable else ''))
        else:
            print(check_tag(args.tag, version()))
    except (OSError, ValueError) as error:
        parser.exit(1, str(error) + '\n')


if __name__ == '__main__':
    main()
