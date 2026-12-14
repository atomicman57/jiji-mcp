#!/bin/sh
set -eu
printf '\033[34m$ node scripts/media/capture-client.mjs\033[0m\n'
sleep 1
node scripts/media/capture-client.mjs
sleep 3
