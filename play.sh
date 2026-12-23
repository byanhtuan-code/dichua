#!/bin/sh
# Starts the game. "./play.sh --lan" lets others on your network join.
cd "$(dirname "$0")" || exit 1
server=./instar-server
[ -x "$server" ] || server=./target/release/instar-server
if [ ! -x "$server" ]; then
  echo "The game is not built yet. Run:  sh tools/build.sh"
  exit 1
fi
( sleep 1; open http://localhost:8790/ || xdg-open http://localhost:8790/ ) >/dev/null 2>&1 &
exec "$server" "$@"
