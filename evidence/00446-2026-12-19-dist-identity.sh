#!/usr/bin/env bash
# Is the built package of one commit byte-identical to that of another?
# Builds each checkout with its own `bun run build` (tsc -p tsconfig.build.json), then compares
# every file under dist/ by SHA-256, and the lockfile and the dependency fields of package.json.
# Usage: dist-identity.sh <installed checkout A> <installed checkout B>
a=$(cd "$1" && pwd) || exit 2
b=$(cd "$2" && pwd) || exit 2
manifest() { (cd "$1/dist" && find . -type f | LC_ALL=C sort | xargs sha256sum); }
for root in "$a" "$b"; do
  echo "checkout: $(git -C "$root" rev-parse HEAD); tracked changes: $(git -C "$root" status --porcelain --untracked-files=no | wc -l)"
  (cd "$root" && bun run build 2>&1 | sed 's/^/  /'; echo "  build exit code: ${PIPESTATUS[0]}")
  echo "  files under dist/: $(manifest "$root" | wc -l)"
  echo "  sha256 of the sorted per-file sha256 list: $(manifest "$root" | sha256sum | cut -d' ' -f1)"
  echo "  dist/gmail/index.js: $(sha256sum < "$root/dist/gmail/index.js" | cut -d' ' -f1)"
  echo "  dist/gmail/lib/message.js: $(sha256sum < "$root/dist/gmail/lib/message.js" | cut -d' ' -f1)"
done
echo
if diff <(manifest "$a") <(manifest "$b") > /dev/null; then
  echo "dist/: identical, file for file"
  code=0
else
  echo "dist/: DIFFERS"
  diff <(manifest "$a") <(manifest "$b") | head -40
  code=1
fi
ra=$(git -C "$a" rev-parse HEAD); rb=$(git -C "$b" rev-parse HEAD)
git -C "$a" diff --quiet "$ra" "$rb" -- src && echo "src/: no difference between the two commits" || { echo "src/: DIFFERS"; code=1; }
git -C "$a" diff --quiet "$ra" "$rb" -- bun.lock && echo "bun.lock: no difference" || { echo "bun.lock: DIFFERS"; code=1; }
deps() { git -C "$a" show "$1:package.json" | python3 -I -c "import json,sys; d=json.load(sys.stdin); print(json.dumps({k:d.get(k) for k in ('dependencies','devDependencies','peerDependencies','type','bin','main','exports','files','engines')}, sort_keys=True))" | sha256sum | cut -d' ' -f1; }
[ "$(deps "$ra")" = "$(deps "$rb")" ] && echo "package.json: dependencies, devDependencies, peerDependencies, type, bin, main, exports, files, and engines identical" || { echo "package.json: those fields DIFFER"; code=1; }
echo "--- exit code: $code"
exit $code
