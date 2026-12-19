#!/usr/bin/env bash
# Mutation check for read_slide_page_thumbnail: apply one small defect at a time to a
# throwaway checkout of the head, run `bun test src/slides`, and record whether the suite
# notices. A mutant is KILLED when the suite fails and SURVIVED when it still passes.
#
# Usage: mutation-check.sh <path to a throwaway checkout of the head, with dependencies installed>
set -u
cd "$1" || exit 2
T=src/slides/tools/read_slide_page_thumbnail
E=src/slides/entities/ThumbnailProperties.ts
killed=0; survived=0; n=0
mutant() { # description, file, perl substitution
  n=$((n+1))
  perl -0pi -e "$3" "$2"
  if git diff --quiet -- "$2"; then echo "M$n NOT-APPLIED | $1"; return; fi
  if bun test src/slides >/dev/null 2>&1; then survived=$((survived+1))
    # A survivor is also offered to the typecheck step, the other gate that could notice it.
    if bun run typecheck >/dev/null 2>&1; then echo "M$n SURVIVED | $1 (tsc --noEmit also passes)"
    else echo "M$n SURVIVED | $1 (bun test src/slides passes; tsc --noEmit fails)"; fi
  else killed=$((killed+1)); echo "M$n KILLED   | $1"; fi
  git checkout -q -- "$2"
}
echo "# head: $(git rev-parse HEAD); bun $(bun --version)"
bun test src/slides >/dev/null 2>&1 && echo "baseline: suite passes unmutated" || { echo "baseline fails"; exit 1; }
mutant "handler sends pageId instead of pageObjectId"            $T/handler.ts 's/pageObjectId: pageId,/pageId,/'
mutant "handler misspells the mimeType query parameter"          $T/handler.ts "s/'thumbnailProperties.mimeType'/'thumbnailProperties.mimetype'/"
mutant "handler misspells the thumbnailSize query parameter"     $T/handler.ts "s/'thumbnailProperties.thumbnailSize'/'thumbnailProperties.size'/"
mutant "handler drops the thumbnailSize query parameter"         $T/handler.ts "s/\n\s*'thumbnailProperties.thumbnailSize': thumbnailProperties\?\.thumbnailSize,//"
mutant "handler drops the mimeType query parameter"              $T/handler.ts "s/\n\s*'thumbnailProperties.mimeType': thumbnailProperties\?\.mimeType,//"
mutant "handler sends mimeType's value as thumbnailSize"         $T/handler.ts "s/thumbnailProperties\?\.thumbnailSize,/thumbnailProperties?.mimeType,/"
mutant "handler skips forGoogle (undefined keys reach the call)" $T/handler.ts 's/getThumbnail\(\n\s*forGoogle\(\{/getThumbnail(\n    ({/'
mutant "projection swaps width and height"                       $T/handler.ts 's/widthPx: data\.width/widthPx: data.height/'
mutant "projection drops heightPx"                               $T/handler.ts 's/\n\s*heightPx: data\.height \?\? undefined,//'
mutant "projection defaults a missing contentUrl to an empty string" $T/handler.ts "s/data\.contentUrl \?\? undefined/data.contentUrl ?? ''/"
mutant "projection defaults a missing width to 0"                $T/handler.ts 's/data\.width \?\? undefined/data.width ?? 0/'
mutant "entity exposes THUMBNAIL_SIZE_UNSPECIFIED"               $E "s/\['LARGE', /['THUMBNAIL_SIZE_UNSPECIFIED', 'LARGE', /"
mutant "entity exposes MIME_TYPE_UNSPECIFIED"                    $E "s/\['PNG'\]/['MIME_TYPE_UNSPECIFIED', 'PNG']/"
mutant "entity drops WIDTH2000_PX"                               $E "s/, 'WIDTH2000_PX'\]/]/"
mutant "entity drops SMALL"                                      $E "s/'SMALL', //"
mutant "entity accepts unknown keys"                             $E 's/z\.strictObject/z.object/'
mutant "input accepts unknown keys"                              $T/schema.ts 's/input: z\.strictObject/input: z.object/'
mutant "input makes pageId optional"                             $T/schema.ts "s/(pageId: z\.string\(\))/\$1.optional()/"
mutant "input makes presentationId optional"                     $T/schema.ts "s/(presentationId: z\n\s*\.string\(\))/\$1\n      .optional()/"
mutant "output renames widthPx to width"                         $T/schema.ts 's/widthPx: z\.int/width: z.int/'
mutant "readOnlyHint false"                                      $T/index.ts 's/readOnlyHint: true/readOnlyHint: false/'
mutant "destructiveHint true"                                    $T/index.ts 's/destructiveHint: false/destructiveHint: true/'
mutant "idempotentHint false"                                    $T/index.ts 's/idempotentHint: true/idempotentHint: false/'
mutant "openWorldHint true"                                      $T/index.ts 's/openWorldHint: false/openWorldHint: true/'
mutant "source URL points at the REST reference"                 $T/index.ts 's#reference/mcp/tools_list/read_slide_page_thumbnail#reference/rest/v1/presentations.pages/getThumbnail#'
mutant "source URL names a sibling tool"                         $T/index.ts 's#tools_list/read_slide_page_thumbnail#tools_list/read_slide_page#'
mutant "registry omits the tool"                                 src/slides/tools/registry.ts 's/\n\s*read_slide_page_thumbnail,\n/\n/'
echo "killed $killed, survived $survived, of $n"
