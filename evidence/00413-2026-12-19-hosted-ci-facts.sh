#!/usr/bin/env bash
# What the hosted CI run on pull request 463 tested and how it ended, read from
# the GitHub API: the run, its jobs, the commit it checked out, and the lines of
# the `check` job log that name the bun version and the test totals.
# usage: hosted-ci-facts.sh <run-id> <head-sha>   (run inside a clone, with gh authorized)
set -u
run=$1; head=$2
repo=simiancraft/google-mcp-suite
echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
gh api "repos/$repo/actions/runs/$run" -q '"run \(.id): workflow \(.name), event \(.event), head_sha \(.head_sha), status \(.status), conclusion \(.conclusion), created \(.created_at), \(.html_url)"'
gh api "repos/$repo/actions/runs/$run/jobs" -q '.jobs[] | "job \(.id) \"\(.name)\": \(.conclusion); steps not successful: \([.steps[] | select(.conclusion != "success") | "\(.name)=\(.conclusion)"] | join(", "))"'
job=$(gh api "repos/$repo/actions/runs/$run/jobs" -q '.jobs[] | select(.name | startswith("Lint")) | .id')
log=$(mktemp)
gh api --allow-escape-sequences "repos/$repo/actions/jobs/$job/logs" > "$log"
echo
echo "lines of the log of job $job ($(wc -l < "$log") lines), timestamps removed:"
grep -E "HEAD is now at|bun-version:|bun install v|bun test v|^[0-9TZ:.-]+ +[0-9]+ (pass|fail)$|Ran [0-9]+ tests" "$log" | sed -E 's/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z //'
merge=$(grep -oE "HEAD is now at [0-9a-f]+" "$log" | head -1 | awk '{print $5}')
rm -f "$log"
echo
echo "commit the job checked out: $(gh api "repos/$repo/commits/$merge" -q '"\(.sha), tree \(.commit.tree.sha), parents \([.parents[].sha] | join(" "))"')"
echo "pull request head:          $(gh api "repos/$repo/commits/$head" -q '"\(.sha), tree \(.commit.tree.sha)"')"
a=$(gh api "repos/$repo/commits/$merge" -q .commit.tree.sha); b=$(gh api "repos/$repo/commits/$head" -q .commit.tree.sha)
[ "$a" = "$b" ] && echo "trees equal: the job tested the same files the head holds" || { echo "TREES DIFFER"; exit 1; }
