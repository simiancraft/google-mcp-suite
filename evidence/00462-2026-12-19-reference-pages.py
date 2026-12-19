"""Fetch the Google reference pages src/tasks/COVERAGE.md cites and print the cited passages.

Usage: python3 -I reference-pages.py <download-dir> <head-sha> <coverage-blob-sha>
Each page is reduced to the text of its <article> element; the discovery document is read as JSON.
"""

import html
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

download_dir = Path(sys.argv[1])
head_sha = sys.argv[2]
coverage_blob = sys.argv[3]

SOURCES = {
    "undelete_task": "https://developers.google.com/workspace/tasks/reference/mcp/tools_list/undelete_task",
    "Task resource": "https://developers.google.com/workspace/tasks/reference/rest/v1/tasks",
    "tasks.patch": "https://developers.google.com/workspace/tasks/reference/rest/v1/tasks/patch",
    "discovery": "https://tasks.googleapis.com/$discovery/rest?version=v1",
}
FILES = {
    "undelete_task": "undelete.html",
    "Task resource": "task.html",
    "tasks.patch": "patch.html",
    "discovery": "discovery.json",
}
# Links on lines this pull request adds or changes (from its diff against the merge base).
CHANGED_LINKS = [
    "https://github.com/simiancraft/google-mcp-suite/issues/372",
    "https://developers.google.com/workspace/tasks/reference/mcp/tools_list/undelete_task",
    "https://developers.google.com/workspace/tasks/reference/rest/v1/tasks",
]


def fetch(url: str, target: Path) -> str:
    """Download url to target with curl and return the HTTP status code."""
    done = subprocess.run(
        ["curl", "-sS", "-L", "-H", "accept-language: en", "-o", str(target), "-w", "%{http_code}", url],
        capture_output=True,
        text=True,
        check=False,
        timeout=120,
    )
    return done.stdout.strip() or f"curl exit {done.returncode}"


def article_text(raw: str) -> tuple[str, bool]:
    """Return the page's <article> text with tags removed, and whether an <article> was found."""
    match = re.search(r"<article\b.*?</article>", raw, flags=re.DOTALL | re.IGNORECASE)
    scoped = match is not None
    body = match.group(0) if match else raw
    body = re.sub(r"<(script|style)\b.*?</\1>", " ", body, flags=re.DOTALL | re.IGNORECASE)
    body = re.sub(r"<[^>]+>", " ", body)
    return re.sub(r"\s+", " ", html.unescape(body)).strip(), scoped


def around(text: str, needle: str, before: int, after: int) -> str:
    """Return the text surrounding the first occurrence of needle."""
    at = text.find(needle)
    if at < 0:
        return "<passage not found>"
    return text[max(0, at - before) : at + after]


status = {name: fetch(url, download_dir / FILES[name]) for name, url in SOURCES.items()}
stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")

print(f"Passages from the Google reference pages that src/tasks/COVERAGE.md cites, fetched again {stamp} with curl.")
print("Each page was reduced to the text of its <article> element; the discovery document was read as JSON.")
print(f"Repository head when checked: {head_sha} (src/tasks/COVERAGE.md blob {coverage_blob}).")
print()
print("Sources (HTTP status of this fetch):")
for name, url in SOURCES.items():
    print(f"  {name}: {url} -> {status[name]}")
print()

undelete, undelete_scoped = article_text((download_dir / FILES["undelete_task"]).read_text(errors="replace"))
print(f"[undelete_task] (article-scoped: {undelete_scoped})")
print(around(undelete, "Restores a deleted task", 26, 400))
print()
for passage in [
    "Only tasks that are not shared can be restored",
    "Tasks of a deleted task list cannot be restored either",
    "Restoring a task that is not deleted has no effect",
    "cannot be restored if the whole recurrence series was deleted",
]:
    print(f"[undelete_task contains: {passage!r}] (article-scoped: {undelete_scoped})")
    print(passage in undelete)
    print()

task, task_scoped = article_text((download_dir / FILES["Task resource"]).read_text(errors="replace"))
print(f"[Task.deleted] (article-scoped: {task_scoped})")
print(around(task, "Flag indicating whether the task has been deleted", 43, 420))
print()
print(f"[Task resource contains: 'For assigned tasks this field is read-only.'] (article-scoped: {task_scoped})")
print("For assigned tasks this field is read-only." in task)
print()

patch, patch_scoped = article_text((download_dir / FILES["tasks.patch"]).read_text(errors="replace"))
print(f"[tasks.patch] (article-scoped: {patch_scoped})")
print(around(patch, "Updates the specified task", 0, 520))
print()
print(f"[tasks.patch article text: count of 'deleted'] (article-scoped: {patch_scoped})")
print(len(re.findall("deleted", patch, flags=re.IGNORECASE)))
print()
print(f"[tasks.patch article text: count of 'restor' or 'undelet'] (article-scoped: {patch_scoped})")
print(len(re.findall("restor|undelet", patch, flags=re.IGNORECASE)))
print()

discovery = json.loads((download_dir / FILES["discovery"]).read_text())
print("[discovery revision]")
print(discovery.get("revision"))
print()
for resource in ["tasklists", "tasks"]:
    print(f"[discovery {resource} methods]")
    print(", ".join(sorted(discovery["resources"][resource]["methods"])))
    print()

print("[links on lines this pull request adds or changes: HTTP status]")
for url in CHANGED_LINKS:
    print(f"{fetch(url, download_dir / 'link.tmp')} {url}")
