# INSTAR: Kingdoms of the Leaf Litter

[![CI](https://github.com/SamG-Coder/instar/actions/workflows/ci.yml/badge.svg)](https://github.com/SamG-Coder/instar/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/SamG-Coder/instar)](https://github.com/SamG-Coder/instar/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A real-time strategy game about insect kingdoms on a forest floor, in the tradition of the
great age-advancing RTS games. You start with one mound, a few Foragers and your people's
champion, gather, build,
moult through four ages and bring an army to your neighbour's door. It runs in the browser:
Rust compiled to WebAssembly, drawn with WebGPU, played browser to browser over WebRTC.

**[Play it now](https://samg-coder.github.io/instar/)**, alone or with friends: no download, no
account.

![Two armies meet: orchid mantises and trap-jaw infantry against tiger beetles, dung rollers and Hercules beetles](docs/battle.jpg)

![A colony in its third instar](docs/colony.jpg)

Four colonies with their own champion and secret study, 19 creatures, 21 buildings, 63 studies,
five kinds of ground, up to eight kingdoms in a match, computer opponents in four strengths,
three ways to win. Names, factions, art, maps, sounds and music are original. Nothing was
downloaded: every model, texture, sound and tune comes out of a script in `tools/`.

## Play

* **In the browser:** <https://samg-coder.github.io/instar/>
* **On your own computer:** take the package for your system from the
  [latest release](https://github.com/SamG-Coder/instar/releases/latest), unpack it and start
  `play`. It brings its own small server, which also gives you room codes and matches on your
  home network. The programs are not signed, so Windows and macOS ask before the first start.

**First steps** in the menu teaches the game in ten small tasks, and the **Field guide** describes
every insect, building and study.

The browser needs WebGPU. The game was tested in Edge, Chromium and Firefox on Windows; Safari 26
has WebGPU too, but nobody has tried it there yet. The first visit loads up to 60 MB, most of it
in the background once the menu is up.

### Controls

| | |
|---|---|
| Left button | select; drag a box for many; double-click for all of a kind; Shift adds |
| Right button | the sensible thing: move, gather, attack, build, enter, mend |
| Shift + order | queue it |
| Letters on the honeycomb | the commands of what is selected; Esc goes back a step |
| Ctrl + 1…9, then 1…9 | make a group, recall it; twice to go there |
| H, `.` | Great Mound, next idle Forager |
| `,` | next idle soldier; with Shift all idle ones; with Ctrl the whole army |
| Space | go to the last alarm |
| Arrows, screen edge, middle drag | scroll |
| Wheel | zoom, until you can count the hairs |
| `[` `]`, or Alt + middle drag | turn the view; Backspace straightens it |
| P, + and − | pause, change the pace (against the computer) |
| Enter, F10 | chat, menu |

## Play together

The host sets the table, the friends press *Ready*, the host starts. Free seats can go to
computer players. How friends get to the table depends on where the game is hosted.

**On the page above.** *Multiplayer → Host a match → Invite a friend* gives you a link. Your
friend opens it and gets a reply to send back to you; paste it, and you are connected. Each friend
gets an invitation of their own. There is no server behind that page: the invitation itself
carries what the two browsers need to find each other.

**On one network, with room codes.** Browsers allow WebGPU only on `localhost` and over https, so
the downloaded server makes itself a certificate:

```powershell
play --lan
```

It prints the address for the others. Their browser warns once about the home-made certificate:
choose *Advanced* and go on. Windows may ask whether the server may use the network; allow it
for private networks. *Host a match* then gives you a room with a four-letter code and a link.

**On your own site.** Put the `web` package of the release on any https web space, and
invitations work as above. For room codes, run `instar-server` on a machine that is reachable over
https (behind Caddy, nginx or a tunnel). If it serves the page as well, rooms work by themselves;
otherwise enter its address under *Settings → Meeting point*.

The server only introduces players to each other. No game traffic passes through it; a running
match needs it again only when somebody comes back after reloading the page. To find a way
through home routers the browsers ask public STUN servers (can be turned off in the settings).
Very strict firewalls need a TURN server, which you can enter there too, as
`turn:example.org name password`.

**When something breaks.** A short interruption mends itself. Whoever reloads or closes the page
in a match with a room code finds *Return to your match* on the title. If the host disappears, another player takes over
within seconds and the match goes on.

Everybody needs the same version of the game; the lobby checks.

## Build

Rust with the `wasm32-unknown-unknown` target, `wasm-bindgen` CLI 0.2.130 and a POSIX shell
(Git Bash is fine):

```powershell
sh tools/build.sh
```

This writes `web/pkg/` and the programs in `target/release/`; `play.cmd` or `play.sh` starts the
game. `--dev` compiles the client much
faster, for a slightly slower game. When the rules in `crates/sim` changed, the script also fights
the battles behind the title screen again, since old ones no longer fit.

```powershell
cargo test --workspace --release
```

`target/release/headless` plays without a screen:

| Command | |
|---|---|
| `match --seed 3 --map 2 --players 4 --level 3` | one match between computer players |
| `survey --games 96` | many matches: who wins, how, and when |
| `duel --age 3 --full` | every kind of soldier against every other, for the same money |
| `determinism` | two worlds and a reloaded snapshot must stay identical |
| `trial` | state hashes to compare with those of a browser |
| `profile`, `watch`, `deaths` | slow ticks; what one army is doing; what killed whom |

`python tools/release.py` makes the packages of a release and the page for a web space; the
workflows in `.github/` do the same for every tag and every change to `main`.

## Rebuild the art and sound

Blender 5.2 (its path in `BLENDER`), Python with numpy and Pillow 11.3 or later, ffmpeg with
libopus. None of this is needed to play or to compile.

```powershell
sh tools/blender/run.sh --view stag_knight
```

`docs/ASSETS.md` has the rest: conventions, file formats, and every command.

## What is where

| | |
|---|---|
| `crates/sim` | the world: rules, computer players, maps. Deterministic, no floating point |
| `crates/net` | lobby and lockstep: bytes in, bytes out, no sockets |
| `crates/client` | renderer, camera, selection, and what JavaScript can call |
| `crates/server` | web server and rooms |
| `crates/headless` | matches without a screen |
| `web` | interface, WebRTC, sound player, finished assets |
| `tools` | scripts that make every asset |
| `docs` | `DESIGN.md`: rules of the game and of the code; `ASSETS.md`: art and sound |

## Licence

[MIT](LICENSE). The game is an original work, not connected to any other game or its publisher.
