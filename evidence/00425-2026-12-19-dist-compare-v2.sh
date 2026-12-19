#!/usr/bin/env bash
# Does the base's movement change what the build emits for the Drive server? Build the previous
# proved head and the current head, each in a clean checkout, and compare the two dist trees.
# This is the second version. The first (dist-compare.sh) judged the whole tree and suited a merge
# that changed no file under src. This one also lists the files that differ by top-level directory
# of dist, and compares the set of files the Drive server loads: every file reached from
# dist/drive/index.js by following relative import and export specifiers, with dist/auth/oauth.js
# added because the transfer-failure driver imports it directly. A specifier that leaves dist
# (package.json) is listed and compared on its own, since it is not a build output.
# Usage: dist-compare-v2.sh <clean checkout of the previous head, dependencies installed> <clean checkout of the current head, dependencies installed>
set -u
prev=$1; head=$2
echo "# dist of the previous proved head against dist of the current head"
echo "previous: $(git -C "$prev" rev-parse HEAD)"
echo "current:  $(git -C "$head" rev-parse HEAD)"
echo "bun: $(bun --version)   node: $(node --version)   date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo
echo "## Files that differ between the two commits (git diff --stat)"
git -C "$head" diff --stat "$(git -C "$prev" rev-parse HEAD)" "$(git -C "$head" rev-parse HEAD)"
echo
for d in "$prev" "$head"; do (cd "$d" && bun run build >/dev/null 2>&1; echo "bun run build at $(git rev-parse --short HEAD): exit $?"); done
echo
count() { find "$1/dist" -type f | wc -l; }
echo "files in dist: previous $(count "$prev"), current $(count "$head")"
echo
echo "## diff -rq previous/dist current/dist"
out=$(diff -rq "$prev/dist" "$head/dist" 2>&1 | sed "s#$prev#previous#g; s#$head#current#g")
[ -n "$out" ] && printf '%s\n' "$out"
echo "(end of diff; $(printf '%s' "$out" | grep -c .) lines)"
echo
echo "## The differing files, counted by top-level directory of dist"
printf '%s\n' "$out" | grep -oE '(previous|current)/dist/[^/ :]+' | sed -E 's#^(previous|current)/dist/##' | sort | uniq -c
echo
echo "## The files the Drive server loads"
closure() {
  node -e '
    const fs = require("fs"); const path = require("path"); const crypto = require("crypto");
    const dist = path.join(process.argv[1], "dist");
    const seen = new Set(); const outside = new Set(); const queue = [path.join(dist, "drive/index.js"), path.join(dist, "auth/oauth.js")];
    while (queue.length) {
      const file = queue.pop();
      if (seen.has(file)) continue;
      seen.add(file);
      const text = fs.readFileSync(file, "utf8");
      for (const m of text.matchAll(/(?:from\s*|import\s*\(?\s*)["\x27](\.{1,2}\/[^"\x27]+)["\x27]/g)) {
        const next = path.resolve(path.dirname(file), m[1]);
        if (next.startsWith(dist + path.sep)) queue.push(next);
        else outside.add(path.relative(process.argv[1], next));
      }
    }
    const rel = [...seen].map((f) => path.relative(dist, f)).sort();
    const all = crypto.createHash("sha256");
    for (const f of rel) all.update(crypto.createHash("sha256").update(fs.readFileSync(path.join(dist, f))).digest("hex") + "  " + f + "\n");
    const tops = {};
    for (const f of rel) tops[f.split("/")[0]] = (tops[f.split("/")[0]] ?? 0) + 1;
    const out = [...outside].sort().map((f) => f + " sha256:" + crypto.createHash("sha256").update(fs.readFileSync(path.join(process.argv[1], f))).digest("hex"));
    console.log(JSON.stringify({ files: rel.length, byTopLevel: tops, digest: all.digest("hex"), list: rel, outside: out.join("; ") }));' "$1"
}
cp=$(closure "$prev") || { echo "## verdict: THE LOADED FILES COULD NOT BE LISTED"; exit 2; }
ch=$(closure "$head") || { echo "## verdict: THE LOADED FILES COULD NOT BE LISTED"; exit 2; }
field() { node -e 'const o = JSON.parse(process.argv[1]); const v = o[process.argv[2]]; console.log(typeof v === "object" ? JSON.stringify(v) : v);' "$1" "$2"; }
echo "previous: $(field "$cp" files) files, by top-level directory $(field "$cp" byTopLevel)"
echo "current:  $(field "$ch" files) files, by top-level directory $(field "$ch" byTopLevel)"
echo "sha256 over every loaded file's sha256 and path: previous $(field "$cp" digest)"
echo "                                                 current  $(field "$ch" digest)"
inboth=$(node -e '
  const loaded = new Set(JSON.parse(process.argv[1]).list.concat(JSON.parse(process.argv[2]).list));
  const differing = process.argv[3].split("\n").map((l) => (l.match(/(?:previous|current)\/dist\/(\S+?)(?: and |: |$)/) ?? [])[1]).filter(Boolean);
  const hit = differing.filter((f) => loaded.has(f));
  console.log(hit.length ? hit.join("\n") : "");' "$cp" "$ch" "$out")
echo "differing files that are among them: $(printf '%s' "$inboth" | grep -c .)"
[ -n "$inboth" ] && printf '%s\n' "$inboth"
echo
echo "## Loaded from outside dist"
echo "previous: $(field "$cp" outside)"
echo "current:  $(field "$ch" outside)"
if [ "$(field "$cp" outside)" != "$(field "$ch" outside)" ]; then
  for f in $(node -e 'console.log(JSON.parse(process.argv[1]).outside.split("; ").map((e) => e.split(" ")[0]).join(" "))' "$ch"); do
    echo "git diff of $f between the two commits:"
    git -C "$head" diff "$(git -C "$prev" rev-parse HEAD)" "$(git -C "$head" rev-parse HEAD)" -- "$f" | grep -E '^[-+][^-+]'
  done
fi
echo
same=0
digest=$(field "$cp" digest)
[ -n "$digest" ] && [ "${#digest}" -eq 64 ] && [ "$digest" = "$(field "$ch" digest)" ] && [ "$(field "$cp" files)" = "$(field "$ch" files)" ] && [ -z "$inboth" ] && same=1
if [ "$same" -eq 1 ]; then
  echo "## verdict: every build output the Drive server loads is identical in the two builds, byte for byte"
  [ "$(field "$cp" outside)" = "$(field "$ch" outside)" ] && echo "## and the files it loads from outside dist are identical too" || echo "## the files it loads from outside dist DIFFER, as shown above"
else
  echo "## verdict: THE BUILD OUTPUTS THE DRIVE SERVER LOADS DIFFER"
fi
[ "$same" -eq 1 ]
