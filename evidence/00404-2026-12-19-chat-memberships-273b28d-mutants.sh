#!/usr/bin/env bash
# Hand-written mutants of the membership code. Each is applied to a clean checkout,
# the membership tests are run, and the checkout is restored. A mutant "survives"
# when the tests still pass, which would mean no test pins that behavior.
# Usage: bash mutants.sh   (from the repository root, clean tree, bun on PATH)
set -u
TESTS="src/chat/lib/membership.test.ts src/chat/tools/list_memberships src/chat/tools/add_membership src/chat/tools/update_membership src/chat/tools/remove_membership"
killed=0; survived=0
base=$(bun test $TESTS 2>&1); basecode=$?
echo "baseline (no mutant): exit $basecode;$(echo "$base" | grep -E "^ +[0-9]+ (pass|fail)$" | tr "\n" ";")"
[ "$basecode" -eq 0 ] || { echo "baseline does not pass; mutant results would mean nothing"; exit 2; }
echo
mutant() { # description, file, sed expression
  local before after
  before=$(git hash-object "$2")
  sed -i -E "$3" "$2"
  after=$(git hash-object "$2")
  if [ "$before" = "$after" ]; then echo "NOT APPLIED  $1"; survived=$((survived+1)); return; fi
  local out fails
  out=$(bun test $TESTS 2>&1); local code=$?
  fails=$(echo "$out" | grep -E "^ +[0-9]+ fail$" | tr -dc 0-9)
  if [ "$code" -eq 0 ] || [ "${fails:-0}" -eq 0 ]; then echo "SURVIVED     $1  (exit $code, ${fails:-0} failing tests)"; survived=$((survived+1)); else echo "killed       $1  (${fails} failing tests)"; killed=$((killed+1)); fi
  git checkout -q -- "$2"
}
L=src/chat/tools/list_memberships/handler.ts
A=src/chat/tools/add_membership/handler.ts
U=src/chat/tools/update_membership/handler.ts
R=src/chat/tools/remove_membership/handler.ts
M=src/chat/lib/membership.ts
mutant "list: page size cap 50 -> 100"                         $L 's/Math\.min\(pageSize, 50\)/Math.min(pageSize, 100)/'
mutant "list: default page size 20 -> 100"                     $L 's/: 20,/: 100,/'
mutant "list: non-positive page size passed through"           $L 's/pageSize > 0/pageSize >= 0/'
mutant "list: apps phase lists unfiltered"                     $L "s/people \? undefined : 'member.type = \"BOT\"'/undefined/"
mutant "list: people phase filters to humans"                  $L "s/people \? undefined : /people ? 'member.type = \"HUMAN\"' : /"
mutant "list: showInvited sent for JOINED_ONLY too"            $L "s/membershipFilter === 'JOINED_AND_INVITED'/membershipFilter !== undefined/"
mutant "list: showGroups also sent in the apps phase"          $L 's/people && includeGroups/includeGroups/'
mutant "list: apps kept in the people phase"                   $L "s/!people \|\| member\?\.userType !== 'APP'/true/"
mutant "list: groupMemberships returned when not asked for"    $L 's/includeGroups \? groupMemberships : undefined/groupMemberships/'
mutant "list: Google cursor dropped"                           $L 's/pageToken: cursor,/pageToken: undefined,/'
mutant "token: people phase ends without an apps token"        $M "s/phase === 'people' \? 'apps:' : undefined/undefined/"
mutant "token: apps phase never ends"                          $M "s/phase === 'people' \? 'apps:' : undefined/'apps:'/"
mutant "token: foreign token accepted as people"               $M "s/if \(!phase\) throw new Error\('pageToken[^;]*;/if (!phase) return { phase: 'people', cursor: undefined };/"
mutant "projection: ROLE_ prefix kept"                         $M "s/membership\.role\?\.replace\(\/\^ROLE_\/, ''\)/membership.role/"
mutant "projection: group name not surfaced"                   $M 's/groupId: membership\.groupMember\?\.name \?\? undefined/groupId: undefined/'
mutant "spaceName: nested resource accepted"                   $M 's/\^spaces\\\/\[\\w-\]\+\$/^spaces\\\/.+$/'
mutant "emailAlias: slash accepted"                            $M 's/\[\^\\s\/\?#%@\]\+@/[^\\s?#%@]+@/'
mutant "memberSegment: users\/me accepted"                     $M "s/memberId === 'users\/me'/memberId === 'users\/nobody'/"
mutant "memberSegment: users\/app accepted"                    $M "s/\|\| user === 'app'//"
mutant "add: groupEmail not refused"                           $A 's/if \(memberEmail === undefined\) \{/if (false) {/'
mutant "add: both identities accepted"                         $A 's/\(memberEmail === undefined\) === \(groupEmail === undefined\)/memberEmail === undefined \&\& groupEmail === undefined/'
mutant "add: member type HUMAN dropped"                        $A "s/, type: 'HUMAN' \}/ }/"
mutant "add: users\/ prefix dropped"                           $A 's/name: `users\/\$\{emailAlias\(memberEmail\)\}`/name: emailAlias(memberEmail)/'
mutant "update: mask role -> *"                                $U "s/updateMask: 'role'/updateMask: '*'/"
mutant "update: role sent without ROLE_ prefix"                $U 's/role: `ROLE_\$\{role\}`/role/'
mutant "update: patch by email alias, not canonical name"      $U 's/name: current\.name,/name: membershipName(conversationId, memberEmail),/'
mutant "update: lookup result not checked"                     $U 's/if \(!current\.name\?\.startsWith\(`\$\{conversationId\}\/members\/`\)\)/if (false)/'
mutant "remove: both identities accepted (email wins)"         $R 's/memberEmail !== undefined && memberId === undefined/memberEmail !== undefined/'
mutant "remove: memberId passed whole"                         $R 's/member = memberSegment\(memberId\)/member = memberId/'
mutant "remove: email not validated"                           $R 's/member = emailAlias\(memberEmail\)/member = memberEmail/'
echo
echo "mutants: $((killed+survived))  killed: $killed  survived or not applied: $survived"
git status --porcelain | wc -l | sed 's/^/tree entries after: /'
