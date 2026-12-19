#!/usr/bin/env bash
# Mutation probe for list_picked_media_items: apply one deliberate defect at a
# time to a scratch checkout of the head, run `bun test src/photos`, and record
# whether the suite fails (killed) or still passes (survived). A mutant counts
# as killed only when a named test fails; one that merely fails to load aborts.
#
# Usage, from a clean scratch checkout of the commit under test with
# dependencies installed:   bash mutation-probe.sh
set -u
H=src/photos/methods/list_picked_media_items/handler.ts
S=src/photos/methods/list_picked_media_items/schema.ts
I=src/photos/methods/list_picked_media_items/index.ts
P=src/photos/lib/pickedMediaItem.ts
R=src/photos/methods/registry.ts
N=src/photos/instructions.ts

echo "head: $(git rev-parse HEAD)"
echo "date: $(date -u +%FT%TZ)"
echo
killed=0; survived=0
mutate() { # title, file, exact text to find, replacement
  local title=$1 file=$2 find=$3 replace=$4
  if ! FIND="$find" REPLACE="$replace" python3 -I -c '
import os, sys
path = sys.argv[1]
text = open(path).read()
find, replace = os.environ["FIND"], os.environ["REPLACE"]
if text.count(find) != 1:
    sys.exit("pattern found %d times" % text.count(find))
open(path, "w").write(text.replace(find, replace))
' "$file"; then echo "ABORT: could not apply: $title"; exit 2; fi
  if NO_COLOR=1 bun test src/photos > /tmp/mutant.log 2>&1; then
    survived=$((survived+1)); echo "SURVIVED  $title"
  else
    if ! grep -qE '^\(fail\)' /tmp/mutant.log; then
      echo "ABORT: mutant broke loading, not a test: $title"; cat /tmp/mutant.log; exit 2
    fi
    killed=$((killed+1))
    echo "killed    $title"
    grep -E '^\(fail\)' /tmp/mutant.log | sed 's/^/            /' | head -4
  fi
  git checkout -q -- src
}

mutate 'handler: stop sending pageToken' "$H" '      pageToken: args.pageToken,
' ''
mutate 'handler: stop sending pageSize' "$H" '      pageSize: args.pageSize,
' ''
mutate 'handler: rename the sessionId query parameter' "$H" 'sessionId: args.sessionId' 'session_id: args.sessionId'
mutate 'handler: POST in place of GET' "$H" "method: 'GET'" "method: 'POST'"
mutate 'handler: call a search endpoint' "$H" 'v1/mediaItems' 'v1/mediaItems:search'
mutate 'handler: drop nextPageToken when the page is empty' "$H" 'nextPageToken: data.nextPageToken' 'nextPageToken: data.mediaItems?.length ? data.nextPageToken : undefined'
mutate 'handler: crash when mediaItems is omitted' "$H" '(data.mediaItems ?? [])' '(data.mediaItems as RestPickedMediaItem[])'
mutate 'handler: retry once after a failure' "$H" '  });
  return {' "  }).catch(() =>
    client.request<{ mediaItems?: RestPickedMediaItem[]; nextPageToken?: string }>({
      method: 'GET',
      url: 'https://photospicker.googleapis.com/v1/mediaItems',
      params: forGoogle({ sessionId: args.sessionId }),
    }),
  );
  return {"
mutate 'projection: drop baseUrl' "$P" '      baseUrl: file.baseUrl,
' ''
mutate 'projection: drop createTime' "$P" '    createTime: item.createTime,
' ''
mutate 'projection: drop width' "$P" '        width: metadata.width,
' ''
mutate 'projection: drop cameraModel' "$P" '        cameraModel: metadata.cameraModel,
' ''
mutate 'projection: drop photoMetadata.exposureTime' "$P" '          exposureTime: photo.exposureTime,
' ''
mutate 'projection: drop videoMetadata.fps' "$P" '          fps: video.fps,
' ''
mutate 'projection: pass an unknown type through' "$P" 'type: narrow(item.type, PickedMediaItem.shape.type.unwrap().options)' 'type: item.type as never'
mutate 'projection: coerce an unknown type to PHOTO' "$P" 'type: narrow(item.type, PickedMediaItem.shape.type.unwrap().options)' "type: narrow(item.type, PickedMediaItem.shape.type.unwrap().options) ?? (item.type ? 'PHOTO' : undefined)"
mutate 'projection: pass an unknown processingStatus through' "$P" '          processingStatus: narrow(
            video.processingStatus,
            metadataShape.videoMetadata.unwrap().shape.processingStatus.unwrap().options,
          ),' '          processingStatus: video.processingStatus as never,'
mutate 'projection: swap id for filename' "$P" "id: item.id ?? ''" "id: item.mediaFile?.filename ?? ''"
mutate 'schema: accept unknown input keys (filters pass silently)' "$S" 'input: z.strictObject({' 'input: z.object({'
mutate 'schema: add an albumId search argument' "$S" '    pageToken: z' '    albumId: z.string().optional(),
    pageToken: z'
mutate 'schema: lift the pageSize ceiling' "$S" '      .max(100)
' ''
mutate 'schema: allow pageSize 0' "$S" '      .min(1)
      .max(100)' '      .min(0)
      .max(100)'
mutate 'schema: make sessionId optional' "$S" "      .describe('The id returned by create_picker_session, once get_session reports it ready.')," "      .optional().describe('The id returned by create_picker_session, once get_session reports it ready.'),"
mutate 'definition: readOnlyHint false' "$I" 'readOnlyHint: true' 'readOnlyHint: false'
mutate 'definition: idempotentHint false' "$I" 'idempotentHint: true' 'idempotentHint: false'
mutate 'definition: openWorldHint true' "$I" 'openWorldHint: false' 'openWorldHint: true'
mutate 'definition: cite the wrong reference page' "$I" 'v1/mediaItems/list' 'v1/mediaItems'
mutate 'registry: leave the operation unregistered' "$R" '  list_picked_media_items,
' ''
mutate 'instructions: name an operation that does not exist' "$N" 'list_picked_media_items and follow' 'list_media_items and follow'
echo
echo "$killed killed, $survived survived, of $((killed+survived)) mutants"
