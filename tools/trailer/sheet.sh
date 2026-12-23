#!/bin/sh
# Several pictures on one sheet:  sh tools/trailer/sheet.sh out.jpg columns width picture…
out=$1; cols=$2; w=$3; shift 3
n=$#; rows=$(( (n + cols - 1) / cols ))
set -- $(for f in "$@"; do printf -- '-i %s ' "$f"; done)
f=""; i=0
while [ $i -lt $n ]; do f="$f[$i:v]scale=$w:-2[s$i];"; i=$((i+1)); done
i=0; while [ $i -lt $n ]; do f="$f[s$i]"; i=$((i+1)); done
if [ "$n" -gt 1 ]; then f="${f}concat=n=$n:v=1,tile=${cols}x${rows}:padding=4"; else f="${f}null"; fi
exec ffmpeg -v error -y "$@" -filter_complex "$f" -frames:v 1 -q:v 3 "$out"
