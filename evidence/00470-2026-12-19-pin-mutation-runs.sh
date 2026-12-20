#!/usr/bin/env bash
# Mutation runs in scratch checkouts. Each case: apply an edit, show its diff,
# run the named tests, record the exit code, then restore the checkout.
# Usage: mutation-runs.sh <head checkout> <base checkout>
# Paths under the checkout are printed relative to it.
set -u
HEAD_WT=$1
BASE_WT=$2
WINGS="src/calendar/operations.test.ts src/chat/operations.test.ts src/docs/operations.test.ts src/drive/operations.test.ts src/gmail/operations.test.ts src/photos/operations.test.ts src/sheets/operations.test.ts src/slides/operations.test.ts src/tasks/operations.test.ts"
t() { bun test "$@" 2>&1; }

# case <title> <checkout> <edit command> <test paths...>
case_run() {
  local title=$1 wt=$2 edit=$3
  shift 3
  cd "$wt" || exit 2
  wt=$(pwd -P)
  echo "################################################################"
  echo "# $title"
  echo "# checkout: $(git rev-parse HEAD)"
  echo "################################################################"
  if [ -n "$edit" ]; then
    bash -c "$edit" || { echo "EDIT FAILED"; exit 2; }
    if git diff --quiet; then echo "EDIT CHANGED NOTHING"; exit 2; fi
    echo "--- the edit"
    git diff --unified=1 | grep -vE '^(diff --git|index )'
  else
    echo "--- no edit (clean checkout)"
  fi
  echo "--- \$ bun test $*"
  # Shown: failures, the summary, and the pass lines of the strict-input pin and
  # of the walker's own tests. Hidden: pass lines of the other pins.
  t "$@" | sed "s#$wt/##g" | grep -vP '^\(pass\) (?!.*(declares strict|nonStrictObjectPaths|openInputPaths|openInputDrift))'
  echo "--- exit code: ${PIPESTATUS[0]}"
  git checkout -q -- . && git diff --quiet && echo "--- checkout restored" || { echo "RESTORE FAILED"; exit 2; }
  echo
}

strip_pins='perl -0pi -e "s/\n    openInputs: \{.*?\n    \},//s" src/calendar/operations.test.ts src/chat/operations.test.ts src/docs/operations.test.ts src/slides/operations.test.ts'
gmail_record="perl -0pi -e 's/input: z\.strictObject\(\{\}\)/input: z.strictObject({ probe: z.record(z.string(), z.unknown()).optional() })/' src/gmail/methods/get_profile/schema.ts"

case_run "A0. Base, unedited: the nine wing pins and the walker's own tests" "$BASE_WT" "" src/lib/testing $WINGS
case_run "A1. Base: add a z.record input field to Gmail get_profile (a wing with no open inputs)" "$BASE_WT" "$gmail_record" src/gmail/operations.test.ts
case_run "B0. Head, unedited: the nine wing pins and the walker's own tests" "$HEAD_WT" "" src/lib/testing $WINGS
case_run "B1. Head: the same z.record input field on Gmail get_profile" "$HEAD_WT" "$gmail_record" src/gmail/operations.test.ts
case_run "C1. Head: remove every openInputs list (the five paths before exemptions)" "$HEAD_WT" "$strip_pins" $WINGS
case_run "C2. Head: mislocate the Slides entry (list the array, not its items)" "$HEAD_WT" \
  "perl -pi -e \"s/'update_presentation\.properties\.requests\.items'/'update_presentation.properties.requests'/\" src/slides/operations.test.ts" src/slides/operations.test.ts
case_run "C3. Head: add an entry no open object answers to, on Gmail" "$HEAD_WT" \
  "sed -i \"s/^    moduleUrl: import\.meta\.url,\$/&\n    openInputs: { 'get_profile.properties.probe': 'A reason for a field that does not exist.' },/\" src/gmail/operations.test.ts" src/gmail/operations.test.ts
case_run "C4. Head: loosen the Slides wrapper around the listed field (z.strictObject to z.object)" "$HEAD_WT" \
  "perl -0pi -e 's/input: z\.strictObject\(\{\n    presentationId/input: z.object({\n    presentationId/' src/slides/tools/update_presentation/schema.ts" src/slides/operations.test.ts
case_run "C5. Head: loosen the Calendar object that holds the two listed maps" "$HEAD_WT" \
  "perl -0pi -e 's/extendedProperties: z\n      \.strictObject\(\{/extendedProperties: z\n      .object({/' src/calendar/methods/patch_event/schema.ts" src/calendar/operations.test.ts
case_run "C6. Head: add a loose sibling beside the listed Slides field" "$HEAD_WT" \
  "perl -0pi -e 's/(    presentationId: z\.string\(\)\.describe\(.The ID of the presentation to update\..\),\n)/\$1    probe: z.object({ a: z.string() }).optional(),\n/' src/slides/tools/update_presentation/schema.ts" src/slides/operations.test.ts
case_run "C7. Head: blank the Docs reason" "$HEAD_WT" \
  "perl -0pi -e \"s/'Maps arbitrary old option IDs[^']*'/'   '/\" src/docs/operations.test.ts" src/docs/operations.test.ts
case_run "C8. Head: put the old condition back in the walker (properties !== undefined)" "$HEAD_WT" \
  "perl -pi -e \"s/rec\['type'\] === 'object' && rec\['additionalProperties'\] !== false/rec['type'] === 'object' \&\& rec['properties'] !== undefined \&\& rec['additionalProperties'] !== false/\" src/lib/testing/surface-pins.ts" src/lib/testing $WINGS
case_run "D1. Head, a limit: loosen a listed typed map's values at the same path (string to unknown)" "$HEAD_WT" \
  "perl -0pi -e 's/private: z\n          \.record\(z\.string\(\), z\.string\(\)\)/private: z\n          .record(z.string(), z.unknown())/' src/calendar/methods/patch_event/schema.ts" src/calendar/operations.test.ts
