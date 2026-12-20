/**
 * Stamp a release version into the text of `server.json`, the suite's MCP registry
 * entry. The registry requires the entry's version and its npm package's version to
 * name a published release, so every `"version"` field takes the same value. The edit
 * is textual, not a parse and re-serialize, so the file keeps its formatting. Text
 * with no version field throws: it is not a registry entry.
 */
export function stampVersion(entry: string, version: string): string {
  const field = /("version":\s*)"[^"]*"/g;
  if (entry.match(field) === null) {
    throw new Error('No "version" field to stamp in the registry entry');
  }
  return entry.replace(field, (_, key: string) => `${key}${JSON.stringify(version)}`);
}
