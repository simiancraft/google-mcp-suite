"""Check that Google's REST reference pages still say what the membership tools' REST mapping relies on.

Usage: python3 -I rest-reference-check.py <dir of page text extracts>
The extracts are the article text of the pages named below, produced by the page-extract script.
Each row is a sentence searched for verbatim in the page; a missing sentence is a failure.
"""
import re, sys
d = sys.argv[1]
BASE = 'https://developers.google.com/workspace/chat/api/reference/rest/v1/'
CHECKS = [
 ('spaces.members/list', 'list', 'apps phase filter is a documented filter', 'To filter by type, set member.type to HUMAN or BOT.'),
 ('spaces.members/list', 'list', 'a filter would drop Google Groups, so the people phase lists unfiltered', "If a filter is set, Google Group memberships that don't match the filter criteria aren't returned."),
 ('spaces.members/list', 'list', 'JOINED_AND_INVITED maps to showInvited', 'When true, also returns memberships associated with invited members, in addition to other types of memberships.'),
 ('spaces.members/list', 'list', 'non-positive page sizes are replaced locally, not sent', 'Negative values return an INVALID_ARGUMENT error.'),
 ('spaces.members/list', 'list', 'user authentication lists what the user can access', 'Listing memberships with User authentication lists memberships in spaces that the authenticated user has access to.'),
 ('User', 'user', 'add_membership names the person users/{email}', "the user's email address can be used as an alias for {user} in API requests."),
 ('spaces.members/create', 'create', 'an add can come back INVITED', "if the specified member has their auto-accept policy turned off, then they're invited, and must accept the space invitation before joining."),
 ('spaces.members/get', 'get', 'update_membership looks the member up by email', "You can use the user's email as an alias for {member}."),
 ('spaces.members/patch', 'patch', 'the patch is addressed by the server-assigned name', 'Identifier. Resource name of the membership, assigned by the server.'),
 ('spaces.members/patch', 'patch', 'role is the only supported update field', 'Currently supported field paths:\nrole'),
 ('spaces.members', 'members', 'REST spells the hosted ASSISTANT_MANAGER role with a ROLE_ prefix', 'ROLE_ASSISTANT_MANAGER'),
 ('spaces.members', 'members', 'NOT_A_MEMBER is a REST state with no hosted equivalent', 'NOT_A_MEMBER'),
 ('spaces.members/delete', 'delete', 'remove_membership accepts an email', 'You can use the email as an alias for {member}.'),
 ('spaces.members/delete', 'delete', 'the only documented name forms; no alias for the caller (users/me)', 'Format: spaces/{space}/members/{member} or spaces/{space}/members/app.'),
 ('spaces.members/delete', 'delete', 'app removal is documented for the calling app only', 'When deleting an app membership, requires the chat.memberships.app scope and spaces/{space}/members/app format.'),
]
print('# REST reference sentences the membership mapping relies on\n')
print('Pages fetched 2026-12-19. Each sentence was searched for verbatim in the page text.\n')
print('| Page | Relied on for | Sentence | Found |')
print('| --- | --- | --- | --- |')
bad = 0
for page, f, why, sentence in CHECKS:
    text = open(f'{d}/{f}.txt', encoding='utf-8').read()
    ok = sentence in text
    bad += not ok
    shown = sentence.replace('\n', ' ')
    print(f"| [{page}]({BASE}{page}) | {why} | {shown} | {'yes' if ok else '**NO**'} |")
aliases = sorted({m for f in ('list', 'get', 'create', 'patch', 'delete', 'members') for m in re.findall(r'members/me\b|users/me\b', open(f'{d}/{f}.txt', encoding='utf-8').read())})
print(f"\nOccurrences of `members/me` or `users/me` in the five method pages and the resource page: {len(aliases)}.")
bad += len(aliases) != 0
print(f'\nMissing sentences or unexpected aliases: {bad}.')
sys.exit(1 if bad else 0)
