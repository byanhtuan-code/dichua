#!/bin/sh
# Shorthand: tools/blender/run.sh [--view] name...   (set BLENDER to your blender executable)
cd "$(dirname "$0")/../.." || exit 1
"${BLENDER:-blender}" -b --factory-startup -noaudio --python tools/blender/build.py -- "$@" 2>&1 |
  grep -v '^Fra:\|^Saved:\|^ Time:\|^$\|^Time:\|^Blender \|^[0-9:.]* *render *|\|^[0-9:.]* *bake *|\|^Info: Baking\|quit$'
