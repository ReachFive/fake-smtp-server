#!/bin/sh
# Packs the package as `npm publish` would, installs the tarball in an empty project and runs the smoke test
# against the installed copy. Run `npm run build` first: the tarball ships build/.
set -eu

repo=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

tarball=$(cd "$repo" && npm pack --silent --pack-destination "$work")
mkdir "$work/app"
cd "$work/app"
npm init -y >/dev/null
npm install --no-audit --no-fund "$work/$tarball" >/dev/null

name=$(node -p "require('$repo/package.json').name")
test -x "node_modules/.bin/fake-smtp-server" || { echo "fake-smtp-server binary missing from the package"; exit 1; }
node "$repo/scripts/smoke.js" "$work/app/node_modules/$name"
