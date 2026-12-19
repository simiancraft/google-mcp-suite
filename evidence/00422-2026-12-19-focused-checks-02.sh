#!/usr/bin/env bash
# Focused checks at the head: the cases that cover the change, their coverage, what the change
# leaves alone, and the operation counts. Run after the CI steps (it reads coverage/lcov.info).
# Second version: the figures after main's watch_changes, watch_file, and stop_channel (Drive 13 + 39 = 52; suite 303).
# Usage: focused-checks.sh <worktree>
cd "$1" || exit 2
echo "# Focused checks for create_file_from_path"
echo "head: $(git rev-parse HEAD); merge base with origin/main: $(git merge-base origin/main HEAD); origin/main: $(git rev-parse origin/main)"
echo "bun: $(bun --version)"
echo
echo "## 1. The cases that cover the change"
echo "\$ bun test src/drive/lib/upload.test.ts src/drive/methods/create_file_from_path"
bun test src/drive/lib/upload.test.ts src/drive/methods/create_file_from_path 2>&1 | sed -e 's/\x1b\[[0-9;]*m//g'
echo "[exit ${PIPESTATUS[0]}]"
echo
echo "## 2. Line and function coverage of the changed source files (from coverage/lcov.info of the CI test step)"
python3 - <<'PY'
cur=None; d={}
for line in open('coverage/lcov.info'):
    line=line.strip()
    if line.startswith('SF:'): cur=line[3:]; d[cur]={}
    elif line.split(':')[0] in ('LF','LH','FNF','FNH'):
        k,v=line.split(':'); d[cur][k]=int(v)
for f in ['src/drive/lib/upload.ts','src/drive/methods/create_file_from_path/handler.ts','src/drive/methods/create_file_from_path/index.ts','src/drive/methods/create_file_from_path/schema.ts','src/drive/methods/registry.ts','src/drive/instructions.ts','src/auth/files.ts','src/auth/config.ts']:
    v=d[f]; print(f"{f}: lines {v['LH']}/{v['LF']}, functions {v['FNH']}/{v['FNF']}")
short=[f for f,v in d.items() if v['LH']!=v['LF'] or v['FNH']!=v['FNF']]
print(f"files in the report: {len(d)}; files below 100% lines or functions: {len(short)}")
PY
echo
echo "## 3. What the change leaves alone"
echo "\$ git diff --stat origin/main...HEAD -- src/drive/tools src/drive/entities src/lib src/gmail src/host src/suite package.json bun.lock tsconfig.json tsconfig.base.json tsconfig.build.json biome.jsonc bunfig.toml knip.json Dockerfile .github"
git diff --stat origin/main...HEAD -- src/drive/tools src/drive/entities src/lib src/gmail src/host src/suite package.json bun.lock tsconfig.json tsconfig.base.json tsconfig.build.json biome.jsonc bunfig.toml knip.json Dockerfile .github
echo "[$(git diff --name-only origin/main...HEAD -- src/drive/tools src/drive/entities src/lib src/gmail src/host src/suite package.json bun.lock tsconfig.json tsconfig.base.json tsconfig.build.json biome.jsonc bunfig.toml knip.json Dockerfile .github | wc -l) files]"
echo
echo "\$ git diff origin/main...HEAD -- src/auth/config.ts src/auth/files.ts   (the only src/auth source changes)"
git diff origin/main...HEAD -- src/auth/config.ts src/auth/files.ts
echo
echo "\$ git diff --stat origin/main...HEAD   (everything the pull request changes)"
git diff --stat origin/main...HEAD
echo
echo "## 4. The operation counts agree"
echo "\$ grep -n 'counts:' src/drive/operations.test.ts"
grep -n 'counts:' src/drive/operations.test.ts
echo "\$ grep -c \"^  [a-z_]*,\$\" src/drive/methods/registry.ts src/drive/tools/registry.ts   (registered names)"
grep -c '^  [a-z_]*,$' src/drive/methods/registry.ts src/drive/tools/registry.ts
echo "\$ grep -n 'create_file_from_path' src/drive/methods/registry.ts"
grep -n 'create_file_from_path' src/drive/methods/registry.ts
echo "\$ grep -rnoE '\b(303|52|39) (operations|REST methods|methods)\b|\b13 (MCP )?tools\b|Drive \(52\)|13 plus 39' README.md ADOPTING.md src/drive/README.md src/drive/COVERAGE.md src/drive/CAPABILITIES.md | sort | uniq"
grep -rnoE '\b(303|52|39) (operations|REST methods|methods)\b|\b13 (MCP )?tools\b|Drive \(52\)|13 plus 39' README.md ADOPTING.md src/drive/README.md src/drive/COVERAGE.md src/drive/CAPABILITIES.md | sort | uniq
echo "\$ grep -rnE '\b(29[5-9]|30[0-2]) operations\b|Drive[^|]{0,40}\b(4[6-9]|5[01]) operations\b|\b3[3-8] REST methods\b|Drive \((4[6-9]|5[01])\)|13 plus 3[3-8]\b' --include='*.md' --include='*.ts' . --exclude=CHANGELOG.md --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=coverage --exclude-dir=.git   (stale figures)"
grep -rnE '\b(29[5-9]|30[0-2]) operations\b|Drive[^|]{0,40}\b(4[6-9]|5[01]) operations\b|\b3[3-8] REST methods\b|Drive \((4[6-9]|5[01])\)|13 plus 3[3-8]\b' --include='*.md' --include='*.ts' . --exclude=CHANGELOG.md --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=coverage --exclude-dir=.git
echo "[$? = grep exit; 1 means no stale figure found]"
echo "\$ grep -rnE '^(<<<<<<<|=======|>>>>>>>)( |\$)' --include='*.md' --include='*.ts' --include='*.json' . --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=coverage --exclude-dir=.git   (conflict markers)"
grep -rnE '^(<<<<<<<|=======|>>>>>>>)( |$)' --include='*.md' --include='*.ts' --include='*.json' . --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=coverage --exclude-dir=.git
echo "[$? = grep exit; 1 means none]"
