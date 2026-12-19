"""Mutation pass over the send_message and add_reaction change.

Usage: python3 mutants.py <checkout-root>
Applies one source mutation at a time to a clean checkout, runs `bun test src/chat`,
records whether the suite failed (mutant killed) or passed (mutant survived), and restores
the file. Run it in a throwaway checkout; it rewrites tracked files while it works.
"""
import os
import subprocess
import sys

root = sys.argv[1]
SEND = "src/chat/tools/send_message/handler.ts"
SEND_INDEX = "src/chat/tools/send_message/index.ts"
REACT = "src/chat/tools/add_reaction/handler.ts"
REACT_INDEX = "src/chat/tools/add_reaction/index.ts"
LIB = "src/chat/lib/send.ts"

MUTANTS = [
    ("send_message declared idempotent", SEND_INDEX, "idempotentHint: false", "idempotentHint: true"),
    ("send_message declared closed-world", SEND_INDEX, "openWorldHint: true", "openWorldHint: false"),
    ("send_message declared destructive", SEND_INDEX, "destructiveHint: false", "destructiveHint: true"),
    ("add_reaction declared non-idempotent", REACT_INDEX, "idempotentHint: true", "idempotentHint: false"),
    ("add_reaction declared closed-world", REACT_INDEX, "openWorldHint: true", "openWorldHint: false"),
    ("reply falls back to a new thread", SEND, "'REPLY_MESSAGE_OR_FAIL'", "'REPLY_MESSAGE_FALLBACK_TO_NEW_THREAD'"),
    ("thread need not belong to the conversation", SEND, "!threadId.startsWith(`${conversationId}/threads/`)", "false"),
    ("thread name shape unchecked", SEND, r"!/^spaces\/[\w-]+\/threads\/[\w-]+$/.test(threadId)", "false"),
    ("conversation id shape loosened", SEND, r"/^spaces\/[\w-]+$/", r"/^spaces\//"),
    ("cards no longer refused", SEND, "if (cards?.length)", "if (cards?.length && false)"),
    ("mention guard skipped", SEND, "assertMentions(messageText);", ""),
    ("Markdown syntax dropped", SEND, "markupSyntax: 'MARKUP_SYNTAX_MARKDOWN',", ""),
    ("thread dropped from the body", SEND, "thread: threadId === undefined ? undefined : { name: threadId },", ""),
    ("citations dropped from the body", SEND, "        elements,\n", ""),
    ("requestId added to the call", SEND, "parent: conversationId,", "parent: conversationId, requestId: 'fixed',"),
    ("created message not projected", SEND, "projectMessage(data)", "projectMessage({})"),
    ("mention cap raised to 11", LIB, "MAX_MENTIONS = 10", "MAX_MENTIONS = 11"),
    ("legacy all-users mention allowed", LIB, r"/<users\/all>|<chat-user", r"/<chat-user"),
    ("chat-user all-users mention allowed", LIB, r"|<chat-user\b[^>]*users\/all(?![\w.@+-])", ""),
    ("literal @all allowed", LIB, r"|(?<![\w@])@all(?![\w-])", ""),
    ("all-users match made case-sensitive", LIB, r"(?![\w-])/i;", r"(?![\w-])/;"),
    ("chat-user users/all matched as a prefix again", LIB, r"users\/all(?![\w.@+-])", r"users\/all"),
    ("chat-user boundary loses word characters", LIB, r"(?![\w.@+-])", r"(?![.@+-])"),
    ("chat-user boundary loses the dot", LIB, r"(?![\w.@+-])", r"(?![\w@+-])"),
    ("chat-user boundary loses the at sign", LIB, r"(?![\w.@+-])", r"(?![\w.+-])"),
    ("chat-user boundary loses the plus", LIB, r"(?![\w.@+-])", r"(?![\w.@-])"),
    ("chat-user boundary loses the hyphen", LIB, r"(?![\w.@+-])", r"(?![\w.@+])"),
    ("@all matched after any character", LIB, r"(?<![\w@])@all", r"@all"),
    ("@all leading boundary loses word characters", LIB, r"(?<![\w@])", r"(?<![@])"),
    ("@all leading boundary loses the at sign", LIB, r"(?<![\w@])", r"(?<![\w])"),
    ("@all matched as a prefix of a longer name", LIB, r"@all(?![\w-])", r"@all"),
    ("@all trailing boundary loses word characters", LIB, r"@all(?![\w-])", r"@all(?![-])"),
    ("@all trailing boundary loses the hyphen", LIB, r"@all(?![\w-])", r"@all(?![\w])"),
    ("legacy mentions not counted", LIB, r"/<chat-user\b|<users\/[^>\s]+>/gi", r"/<chat-user\b/gi"),
    ("citation cap raised to 21", LIB, "MAX_CITATIONS = 20", "MAX_CITATIONS = 21"),
    ("source cap raised to 51", LIB, "MAX_CITED_SOURCES = 50", "MAX_CITED_SOURCES = 51"),
    ("duplicate citation ids allowed", LIB, "if (new Set(ids).size !== ids.length)", "if (false)"),
    ("footer sources not counted toward the cap", LIB, "footerCitedSources.length +\n", "0 +\n"),
    ("source url sent under the wrong key", LIB, "uri: url,", "url,"),
    ("snippet text dropped", LIB, "text: snippet,", ""),
    ("image preview dropped", LIB, "imagePreview: imageUrl === undefined ? undefined : { imageUri: imageUrl },", ""),
    ("footer text dropped", LIB, "footer: footer === undefined ? undefined : { text: footer },", ""),
    ("empty citation list sent as an empty array", LIB, "citations: inlineCitations.length\n", "citations: true\n"),
    ("empty elements object sent", LIB, "if (sources === 0) return undefined;", ""),
    ("message id shape loosened", REACT, r"/^spaces\/[\w-]+\/messages\/[\w.-]+$/", r"/^spaces\//"),
    ("emoji sent as a custom emoji", REACT, "{ emoji: { unicode: emoji } }", "{ emoji: { customEmoji: { name: emoji } } }"),
    ("reaction attached to the space, not the message", REACT, "parent: messageId,", "parent: messageId.split('/messages/')[0],"),
    ("reaction returned instead of discarded", REACT, "await chat.spaces.messages.reactions.create({", "return chat.spaces.messages.reactions.create({"),
]

env = dict(os.environ)
env["NO_COLOR"] = "1"


def run_tests():
    done = subprocess.run(["bun", "test", "src/chat"], cwd=root, env=env, capture_output=True, text=True)
    lines = [line.strip() for line in (done.stdout + done.stderr).splitlines() if line.startswith("(fail)")]
    # bun prints each failure inline and again in its summary; keep one, without the timing.
    failing = list(dict.fromkeys(line.rsplit(" [", 1)[0] for line in lines))
    return done.returncode, failing


head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=root, capture_output=True, text=True).stdout.strip()
print(f"# Mutation pass: bun test src/chat against one mutation at a time")
print(f"head: {head}")
print(f"mutants: {len(MUTANTS)}")
code, _ = run_tests()
print(f"baseline (no mutation): exit code {code}")
print()
killed = survived = 0
for title, path, old, new in MUTANTS:
    full = os.path.join(root, path)
    original = open(full, encoding="utf-8").read()
    if original.count(old) != 1:
        print(f"NOT APPLIED  {title}: pattern found {original.count(old)} times in {path}")
        survived += 1
        continue
    open(full, "w", encoding="utf-8").write(original.replace(old, new))
    try:
        code, failing = run_tests()
    finally:
        open(full, "w", encoding="utf-8").write(original)
    if code != 0:
        killed += 1
        print(f"KILLED    {title} ({path})")
        for line in failing[:3]:
            print(f"            {line}")
        if len(failing) > 3:
            print(f"            ... and {len(failing) - 3} more failing tests")
    else:
        survived += 1
        print(f"SURVIVED  {title} ({path})")
print()
print(f"mutants: {len(MUTANTS)}; killed: {killed}; survived or not applied: {survived}")
