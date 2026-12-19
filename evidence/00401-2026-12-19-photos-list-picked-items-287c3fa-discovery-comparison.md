Discovery document: photospicker:v1, revision 20261217 (fetched live)
Wire definition: list_picked_media_items from dist/photos/service.js

| What | Google discovery | Wire definition | Result |
| --- | --- | --- | --- |
| HTTP method | GET | GET (observed from the handler) | match |
| URL | https://photospicker.googleapis.com/v1/mediaItems | https://photospicker.googleapis.com/v1/mediaItems (observed from the handler) | match |
| query parameter names sent | sessionId (required) | sessionId (observed with only sessionId given) | match |
| query parameters | pageSize, pageToken, sessionId | pageSize, pageToken, sessionId | match: same names, nothing added |
| parameter pageToken | string, query | string | match |
| parameter pageSize | integer, query | integer, 1..100 | match |
| parameter sessionId | string, query | string | match |
| additional input keys | n/a | additionalProperties: false | match: strict input |
| response fields | mediaItems, nextPageToken | mediaItems, nextPageToken | match: same field names |
| response.mediaItems | array of PickedMediaItem | array of object | match |
| response.mediaItems[] fields | createTime, id, mediaFile, type | createTime, id, mediaFile, type | match: same field names |
| response.mediaItems[].createTime | string (google-datetime) | string (date-time) | match |
| response.mediaItems[].id | string | string | match |
| response.mediaItems[].mediaFile | $ref MediaFile | object | match |
| response.mediaItems[].mediaFile fields | baseUrl, filename, mediaFileMetadata, mimeType | baseUrl, filename, mediaFileMetadata, mimeType | match: same field names |
| response.mediaItems[].mediaFile.baseUrl | string | string (uri) | match |
| response.mediaItems[].mediaFile.filename | string | string | match |
| response.mediaItems[].mediaFile.mediaFileMetadata | $ref MediaFileMetadata | object | match |
| response.mediaItems[].mediaFile.mediaFileMetadata fields | cameraMake, cameraModel, height, photoMetadata, videoMetadata, width | cameraMake, cameraModel, height, photoMetadata, videoMetadata, width | match: same field names |
| response.mediaItems[].mediaFile.mediaFileMetadata.cameraMake | string | string | match |
| response.mediaItems[].mediaFile.mediaFileMetadata.cameraModel | string | string | match |
| response.mediaItems[].mediaFile.mediaFileMetadata.height | integer (int32) | integer | match |
| response.mediaItems[].mediaFile.mediaFileMetadata.photoMetadata | $ref PhotoMetadata | object | match |
| response.mediaItems[].mediaFile.mediaFileMetadata.photoMetadata fields | apertureFNumber, exposureTime, focalLength, isoEquivalent | apertureFNumber, exposureTime, focalLength, isoEquivalent | match: same field names |
| response.mediaItems[].mediaFile.mediaFileMetadata.photoMetadata.apertureFNumber | number (float) | number | match |
| response.mediaItems[].mediaFile.mediaFileMetadata.photoMetadata.exposureTime | string (google-duration) | string | match |
| response.mediaItems[].mediaFile.mediaFileMetadata.photoMetadata.focalLength | number (float) | number | match |
| response.mediaItems[].mediaFile.mediaFileMetadata.photoMetadata.isoEquivalent | integer (int32) | integer | match |
| response.mediaItems[].mediaFile.mediaFileMetadata.videoMetadata | $ref VideoMetadata | object | match |
| response.mediaItems[].mediaFile.mediaFileMetadata.videoMetadata fields | fps, processingStatus | fps, processingStatus | match: same field names |
| response.mediaItems[].mediaFile.mediaFileMetadata.videoMetadata.fps | number (double) | number | match |
| response.mediaItems[].mediaFile.mediaFileMetadata.videoMetadata.processingStatus | enum UNSPECIFIED, PROCESSING, READY, FAILED | enum PROCESSING, READY, FAILED | match: every value but the unspecified one |
| response.mediaItems[].mediaFile.mediaFileMetadata.width | integer (int32) | integer | match |
| response.mediaItems[].mediaFile.mimeType | string | string | match |
| response.mediaItems[].type | enum TYPE_UNSPECIFIED, PHOTO, VIDEO | enum PHOTO, VIDEO | match: every value but the unspecified one |
| response.nextPageToken | string | string | match |

36 comparisons, 0 mismatches.

Google's own description of the method, verbatim:
> Returns a list of media items picked by the user during the specified session. A `FAILED_PRECONDITION` error is returned if the user has not yet finished picking media items for the specified session. In this scenario, your application should poll `sessions.get` until the session is ready before retrying this method.

Google's own description of pageSize, verbatim:
> Optional. The maximum number of media items to return. The service may return fewer than this value (including zero results). If unspecified or set to 0, at most 50 media items is returned. The maximum value is 100; values above 100 will be coerced to 100. Negative values will result in an `INVALID_ARGUMENT` error.
