#!/usr/bin/env python3
"""Read-only proof that what is hosted is this release. Changes nothing anywhere.

    python3 kit/tools/publish.py verify --base-url https://you.github.io/your-repo/ [--base-url ...] [--wait 300] [--again 300]

For each address:
  the stable manifest at /arcade/manifest.json and every file it names: same size, same SHA-256
  /discovery/cover.png and trailer.webm, and the release's own manifest under /releases/<version>/
  the site root: the browser page and every file it loads equal the local files
  headers: any site may read the manifest and the files (Access-Control-Allow-Origin: *), and nothing
  in between may rewrite them (Cache-Control: no-transform); a host that recompresses pictures breaks installs
the promo and card: the addresses the LIVE manifest names answer 200 with the bytes art/cdn.json says came back
  from the CDN when they were uploaded (no redirect; a placeholder or a stale file fails)
--again N fetches one picture (or the largest file) a second time N seconds later, since a CDN has
swapped bytes minutes after a clean check. --wait N retries the whole check while a deploy lands.
One line per check. From wonder-patch/tools/publish.py.
"""
import argparse
import hashlib
import json
import sys
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

sys.dont_write_bytecode = True  # nothing may be added to kit/: a test in every game checks it byte for byte
sys.path.insert(0, str(Path(__file__).resolve().parent))
import release  # noqa: E402


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise HTTPError(newurl, code, 'Redirects forbidden', headers, fp)


OPENER = build_opener(NoRedirect())


def fetch(url):
    release.cubby_manifest.check_url(url)
    parsed = urlsplit(url)
    if parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password or parsed.fragment:
        raise ValueError('Direct HTTPS URL required')
    request = Request(url, headers={'Accept-Encoding': 'identity', 'Cache-Control': 'no-cache', 'Origin': 'https://cubbyarcade.com', 'User-Agent': 'cubby-kit-publish'})
    with OPENER.open(request, timeout=60) as response:
        if response.status != 200:
            raise ValueError('Expected HTTP 200: ' + url)
        return response.read(256 * 1024 * 1024), {key.lower(): value for key, value in response.headers.items()}


# Addresses served without Cache-Control: no-transform. Matching bytes prove nothing was rewritten this time, so this
# is a warning, not a failure: some hosts (GitHub Pages) can't set the header and don't rewrite pictures.
TRANSFORMABLE = []


def fetch_exact(url, expected, headers=False):
    content, got = fetch(url)
    if len(content) != len(expected) or hashlib.sha256(content).digest() != hashlib.sha256(expected).digest():
        raise ValueError(f'Published size/SHA-256 mismatch: {url} ({len(content)} bytes hosted, {len(expected)} local)')
    if headers:
        if got.get('access-control-allow-origin') != '*':
            raise ValueError('No Access-Control-Allow-Origin: * on ' + url + ' (the store cannot install from this host; apply hosting.toml)')
        if 'no-transform' not in got.get('cache-control', ''):
            TRANSFORMABLE.append(url)
    return got


def fetch_video(url, upload):
    """A promo or card on the CDN: HTTP 200 and the size and SHA-256 recorded when it was uploaded."""
    try:
        content, _ = fetch(url)
    except HTTPError as error:
        raise ValueError(f'The CDN answered {error.code} for {url}')
    if len(content) != upload['served_size'] or hashlib.sha256(content).hexdigest() != upload['served_sha256']:
        raise ValueError(f'The CDN does not serve the uploaded file: {url} ({len(content)} bytes, {upload["served_size"]} uploaded)')


def deployment_base(value):
    if not value:
        raise ValueError('Provide --base-url (HTTPS deployment directory)')
    release.cubby_manifest.check_url(value)
    if urlsplit(value).scheme != 'https':
        raise ValueError('HTTPS deployment base URL required')
    if any(part in ('.', '..') for part in urlsplit(value).path.split('/')):
        raise ValueError('Deployment base must not contain dot segments')
    return value.rstrip('/') + '/'


def verify(base, root=release.ROOT):
    """Every check for one address. Returns the lines to print; raises on the first thing that is wrong."""
    value = release.version(root)
    folder = root / 'releases' / value
    retained = release.read_snapshot(folder, root)
    stable = release.stable_manifest(retained, root)
    lines = []
    fetch_exact(base + 'arcade/manifest.json', release.cubby_manifest.encode(stable), headers=True)
    live = json.loads(fetch(base + 'arcade/manifest.json')[0])
    uploads = release.videos(release.read_regular(folder / 'files', retained.get('attract', 'trailer.webm')), root)
    for name, metadata in stable['files'].items():
        url = release.cubby_manifest.resolve_url(metadata['url'], base + 'arcade/manifest.json')
        fetch_exact(url, release.read_regular(folder / 'files', name), headers=True)
    lines.append(f'ok     {base}: stable manifest is {value}; its {len(stable["files"])} files match by size and SHA-256, each readable from any site')
    for kind in (release.VIDEOS if uploads else ()):
        if live.get(kind) != uploads[kind]['url']:
            raise ValueError(f'The live manifest names {live.get(kind)!r} as its {kind}, not {uploads[kind]["url"]}')
        fetch_video(live[kind], uploads[kind])
    if uploads:
        lines.append(f'ok     {base}: the manifest\'s promo and card answer 200 with the bytes uploaded: {live["promo"]} {live["card"]}')
    fetch_exact(base + f'releases/{value}/manifest.json', (folder / 'manifest.json').read_bytes(), headers=True)
    for name in release.DISCOVERY:
        fetch_exact(base + 'discovery/' + name, (folder / 'files' / name).read_bytes(), headers=True)
    lines.append(f'ok     {base}: the release manifest, cover and trailer match')
    site = release.site_names(root)
    for name in site:
        fetch_exact(base + quote(name, safe='/'), release.read_regular(root, name))
    fetch_exact(base, release.read_regular(root, 'index.html'))
    lines.append(f'ok     {base}: the site root and the {len(site)} files of the browser page match the local files')
    listing = release.feed(root)
    if listing:
        fetch_exact(base + 'feed.json', listing, headers=True)
        lines.append(f'ok     {base}: feed.json is this game\'s listing, readable from any site')
    if TRANSFORMABLE:
        lines.append(f'warn   {base}: {len(set(TRANSFORMABLE))} files have no Cache-Control: no-transform. The bytes match now; a host that recompresses pictures would break installs (GitHub Pages does not)')
    return lines


def probe(root=release.ROOT):
    """The file fetched twice: a picture if the release has one (pictures are what a CDN rewrites), else its largest file."""
    folder = root / 'releases' / release.version(root) / 'files'
    files = sorted((p for p in folder.rglob('*') if p.is_file()), key=lambda p: (p.suffix.lower() not in ('.png', '.jpg', '.jpeg', '.webp'), -p.stat().st_size))
    return files[0].relative_to(folder).as_posix(), files[0].read_bytes()


def wait_for(check, timeout):
    deadline = time.monotonic() + timeout
    while True:
        try:
            return check()
        except (OSError, ValueError, URLError):
            if time.monotonic() >= deadline:
                raise
            time.sleep(15)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('command', choices=['verify'])
    parser.add_argument('--wait', type=int, default=0, help='seconds to keep retrying while a deploy lands')
    parser.add_argument('--again', type=int, default=0, help='seconds before one file is fetched a second time')
    parser.add_argument('--base-url', action='append', required=True, help='HTTPS address of the site; give it once per hostname')
    args = parser.parse_args()
    failed = False
    try:
        bases = [deployment_base(value) for value in args.base_url]
    except (OSError, ValueError) as error:
        parser.exit(1, str(error) + '\n')
    for base in bases:
        try:
            for line in wait_for(lambda: verify(base), args.wait):
                print(line, flush=True)
        except (OSError, ValueError, KeyError, URLError) as error:
            failed = True
            print(f'FAILED {base}: {error}', flush=True)
    if args.again and not failed:
        name, data = probe()
        time.sleep(args.again)
        for base in bases:
            url = base + f'releases/{release.version()}/' + quote(name, safe='/')
            try:
                fetch_exact(url, data, headers=True)
                print(f'ok     {base}: {name} fetched again {args.again} s later, still the same bytes', flush=True)
            except (OSError, ValueError, URLError) as error:
                failed = True
                print(f'FAILED {base}: second fetch: {error}', flush=True)
    elif not failed:
        print('not checked: a second fetch minutes later (run with --again 300)')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
