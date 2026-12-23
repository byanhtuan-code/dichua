"""Everything that leaves this folder for the public. Build first: sh tools/build.sh

    python tools/release.py site [--url https://example.org/instar/] [--trailer film.mp4]
        build/site: the game for any https web space, the trailer in trailer/
    python tools/release.py web
        build/release/instar-VERSION-web.zip: the same, packed
    python tools/release.py package windows-x64 [path/to/instar-server]
        build/release/instar-VERSION-windows-x64.zip (.tar.gz elsewhere): game and server
    python tools/release.py check FILE...
        unpack each package somewhere else, start it, and ask it for the game
"""

import base64
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tarfile
import tempfile
import time
import tomllib
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'build' / 'release'
VERSION = tomllib.loads((ROOT / 'Cargo.toml').read_text('utf8'))['workspace']['package']['version']

READ_ME = '''INSTAR: Kingdoms of the Leaf Litter   {version}
=====================================================

A real-time strategy game among insects, for one to eight players.
{home}

Start      {start}
           The game opens in your browser at http://localhost:8790/
           Leave the small server window open while you play.

Browser    One with WebGPU: a current Chrome or Edge, Safari 26, or Firefox
           on Windows and Mac.

New here?  "First steps" in the menu teaches the game in ten small tasks.
           The "Field guide" describes every insect, building and study.

Together   In one house:   start it as  {lan}
           It prints the address for the others. Their browser warns once,
           because the certificate was made on this computer: choose
           "Advanced" and go on to the page.
           Far apart:      all of you open {home}
           and swap invitations there. No server and no account needed.

{unsigned}
The game is free software under the MIT licence (LICENSE.txt). The libraries
inside are listed in THIRD-PARTY.txt.
'''
HOME = 'https://samg-coder.github.io/instar/'


# ---------------------------------------------------------------- web space

def site(to, url=None, film=None):
    """web/ without the room server: rooms do not exist there, invitations do."""
    if not (ROOT / 'web/pkg/instar_bg.wasm').is_file():
        sys.exit('Build the game first: sh tools/build.sh')
    shutil.rmtree(to, ignore_errors=True)
    shutil.copytree(ROOT / 'web', to, ignore=shutil.ignore_patterns('*.gz'))
    page = (to / 'index.html').read_text('utf8')
    here = '<meta name="rooms" content="here">'
    assert here in page
    page = page.replace(here, '<meta name="rooms" content="none">')
    if url:
        title = re.search(r'<title>(.*?)</title>', page)[1]
        about = re.search(r'name="description" content="(.*?)"', page)[1]
        tags = [('property', 'og:type', 'website'), ('property', 'og:url', url), ('property', 'og:title', title), ('property', 'og:description', about),
                ('property', 'og:image', url + 'assets/ui/card.jpg'), ('property', 'og:image:width', '1200'), ('property', 'og:image:height', '630'),
                ('name', 'twitter:card', 'summary_large_image')]
        page = page.replace('</head>', f'<link rel="canonical" href="{url}">\n' + ''.join(f'<meta {k}="{n}" content="{v}">\n' for k, n, v in tags) + '</head>')
    (to / 'index.html').write_text(page, 'utf8', newline='\n')
    if film:
        (to / 'trailer').mkdir()
        shutil.copy(film, to / 'trailer/instar-trailer.mp4')
        shutil.copy(ROOT / 'docs/trailer.jpg', to / 'trailer/trailer.jpg')
        page = (ROOT / 'tools/trailer/page.html').read_text('utf8')
        if url:
            title = re.search(r'<title>(.*?)</title>', page)[1]
            about = re.search(r'name="description" content="(.*?)"', page)[1]
            tags = {'og:type': 'video.other', 'og:url': url + 'trailer/', 'og:title': title, 'og:description': about, 'og:image': url + 'trailer/trailer.jpg',
                    'og:video': url + 'trailer/instar-trailer.mp4', 'og:video:type': 'video/mp4', 'og:video:width': '1920', 'og:video:height': '1080'}
            page = page.replace('</head>', ''.join(f'<meta property="{k}" content="{v}">\n' for k, v in tags.items()) + '<meta name="twitter:card" content="summary_large_image">\n</head>')
        (to / 'trailer/index.html').write_text(page, 'utf8', newline='\n')
    (to / 'LICENSE.txt').write_text((ROOT / 'LICENSE').read_text('utf8'), 'utf8', newline='\n')
    (to / 'THIRD-PARTY.txt').write_text(licences('instar-client', 'wasm32-unknown-unknown'), 'utf8', newline='\n')
    return to


# ---------------------------------------------------------------- licences

MIT = '''Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.'''


def host():
    return re.search(r'host: (\S+)', subprocess.run(['rustc', '-vV'], capture_output=True, text=True, check=True).stdout)[1]


def licences(*wanted):
    """The texts of all crates that end up in (package, target, package, target, ...)."""
    found = {}
    for package, target in zip(wanted[::2], wanted[1::2]):
        m = json.loads(subprocess.run(['cargo', 'metadata', '--format-version', '1', '--locked', '--filter-platform', target],
                                      cwd=ROOT, capture_output=True, encoding='utf8', check=True).stdout)
        nodes = {n['id']: n for n in m['resolve']['nodes']}
        todo, seen = [p['id'] for p in m['packages'] if p['name'] == package], set()
        while todo:
            i = todo.pop()
            if i in seen:
                continue
            seen.add(i)
            # Tools of the build and of the tests are not shipped.
            todo += [d['pkg'] for d in nodes[i]['deps'] if any(k['kind'] is None for k in d['dep_kinds'])]
        for p in m['packages']:
            if p['id'] in seen and p['source']:
                found[p['name'], p['version']] = p
    texts = {}
    for key, p in sorted(found.items()):
        folder = Path(p['manifest_path']).parent
        files = sorted(f for f in folder.iterdir() if f.is_file() and re.match(r'(?i)(licen[cs]e|copying|unlicense|notice|copyright)', f.name))
        # Of a choice of licences, take MIT.
        mit = [f for f in files if 'mit' in f.name.lower()]
        if mit and re.search(r'\bOR\b|/', p['license'] or '') and ' AND ' not in p['license']:
            files = mit
        text = '\n\n'.join(f.read_text('utf8', 'replace').replace('\r\n', '\n').strip() for f in files)
        if not text:
            text = f'The package itself carries no licence text. It names {p["license"]}; the MIT licence reads:\n\n{MIT}'
        texts.setdefault(re.sub(r'\s+', ' ', text), (text, []))[1].append(p)
    out = ['Third-party software in INSTAR', '==============================', '',
           'The game is written in Rust and contains its standard library (MIT OR Apache-2.0,', 'https://github.com/rust-lang/rust, Copyright (c) The Rust Project Contributors)', 'and the following crates:', '']
    out += [f'  {n} {v}  ({p["license"]})  {p["repository"] or ""}'.rstrip() for (n, v), p in sorted(found.items())]
    for text, users in texts.values():
        out += ['', '-' * 78, ', '.join(f'{p["name"]} {p["version"]}' for p in users), '-' * 78, '', text]
    return '\n'.join(out) + '\n'


# ---------------------------------------------------------------- packages

def pack(folder, name, runs=()):
    OUT.mkdir(parents=True, exist_ok=True)
    top = name
    files = sorted(p for p in folder.rglob('*') if p.is_file())
    if name.endswith(('linux-x64', 'macos-arm64')):
        to = OUT / f'{name}.tar.gz'

        def tidy(i):
            # Who packed it and on which account matters to nobody.
            i.uid = i.gid = 0
            i.uname = i.gname = ''
            i.mode = 0o755 if Path(i.name).name in runs else 0o644
            return i
        with tarfile.open(to, 'w:gz', compresslevel=9) as t:
            for p in files:
                t.add(p, f'{top}/{p.relative_to(folder).as_posix()}', filter=tidy)
    else:
        to = OUT / f'{name}.zip'
        with zipfile.ZipFile(to, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            for p in files:
                z.write(p, f'{top}/{p.relative_to(folder).as_posix()}')
    print(f'{to.relative_to(ROOT).as_posix()}  {to.stat().st_size / 1e6:.1f} MB')
    return to


def package(kind, server=None):
    windows = kind.startswith('windows')
    exe = 'instar-server.exe' if windows else 'instar-server'
    server = Path(server) if server else ROOT / 'target/release' / exe
    to = ROOT / 'build' / 'package'
    shutil.rmtree(to, ignore_errors=True)
    shutil.copytree(ROOT / 'web', to / 'web')
    shutil.copy2(server, to / exe)
    start = {'w': 'play.cmd', 'l': 'play.sh', 'm': 'play.command'}[kind[0]]
    unsigned = {'w': 'Windows does not know this program yet and may ask before the first start:\nit is not signed. If you would rather not run it, play on the page above.\n',
                'm': 'macOS does not know this program yet and stops the first start: it is not\nsigned. If you would rather not allow it, play on the page above.\n', 'l': ''}[kind[0]]
    if windows:
        shutil.copy2(ROOT / 'play.cmd', to / start)
    else:
        (to / start).write_text((ROOT / 'play.sh').read_text('utf8'), 'utf8', newline='\n')
    text = READ_ME.format(version=VERSION, home=HOME, start='double-click play.cmd' if windows else f'run ./{start}', lan='play --lan' if windows else f'./{start} --lan', unsigned=unsigned)
    end = '\r\n' if windows else '\n'
    for name, t in (('README.txt', text), ('LICENSE.txt', (ROOT / 'LICENSE').read_text('utf8')),
                    ('THIRD-PARTY.txt', licences('instar-client', 'wasm32-unknown-unknown', 'instar-server', host()))):
        (to / name).write_text(t, 'utf8', newline=end)
    return pack(to, f'instar-{VERSION}-{kind}', (exe, start))


def check(file):
    """Does it run where nothing of this folder is near?"""
    with tempfile.TemporaryDirectory() as tmp:
        shutil.unpack_archive(file, tmp, **({'filter': 'data'} if str(file).endswith('.gz') else {}))
        top = next(Path(tmp).iterdir())
        names = {p.name for p in top.iterdir()}
        assert {'README.txt', 'LICENSE.txt', 'THIRD-PARTY.txt', 'web'} <= names, names
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            port = s.getsockname()[1]
        run = subprocess.Popen([next(p for p in top.iterdir() if p.stem == 'instar-server'), '--port', str(port)], cwd=tmp)
        try:
            for _ in range(50):
                try:
                    page = urllib.request.urlopen(f'http://127.0.0.1:{port}/', timeout=5).read()
                    break
                except OSError:
                    time.sleep(0.1)
            assert b'INSTAR' in page
            wasm = urllib.request.urlopen(f'http://127.0.0.1:{port}/pkg/instar_bg.wasm', timeout=5)
            assert wasm.headers['content-type'] == 'application/wasm' and wasm.read(4) == b'\0asm'
            with socket.create_connection(('127.0.0.1', port), 5) as s:
                key = base64.b64encode(os.urandom(16)).decode()
                s.sendall(f'GET /signal HTTP/1.1\r\nHost: localhost:{port}\r\nOrigin: http://localhost:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n'.encode())
                assert s.recv(64).startswith(b'HTTP/1.1 101'), 'no rooms'
        finally:
            run.terminate()
            run.wait(10)
    print(f'{Path(file).name}: starts, serves the game, keeps rooms')


if __name__ == '__main__':
    match sys.argv[1:]:
        case ['site', *more] if len(more) % 2 == 0 and set(more[::2]) <= {'--url', '--trailer'}:
            given = dict(zip(more[::2], more[1::2]))
            url = given.get('--url')
            print(site(ROOT / 'build/site', url and url.rstrip('/') + '/', given.get('--trailer')))
        case ['web']:
            pack(site(ROOT / 'build/site-packed'), f'instar-{VERSION}-web')
        case ['package', kind, *server]:
            package(kind, *server)
        case ['check', *files] if files:
            for f in files:
                check(f)
        case _:
            sys.exit(__doc__)
