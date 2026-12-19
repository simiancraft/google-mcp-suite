// Run only the built Photos probe for one account and print the shape of what it throws.
// Usage: GOOGLE_MCP_DIR=<config dir> node probe-live.mjs <repo-root> <account>
const [root, account] = process.argv.slice(2);
const { SERVICES } = await import(`${root}/dist/doctor/services.js`);
const photos = SERVICES.find((s) => s.name === 'photos');
console.log(`photos entry: implemented=${photos.implemented}, api=${photos.api}, scopes=${JSON.stringify(photos.scopes)}`);
try {
  console.log(`probe resolved: ${await photos.probe(account)}`);
} catch (error) {
  const body = error?.response?.data?.error;
  console.log('probe threw:');
  console.log(`  request: ${error?.config?.method} ${error?.config?.url}`);
  console.log(`  HTTP status: ${error?.response?.status}`);
  console.log(`  error.status: ${body?.status}`);
  console.log(`  error.message: ${body?.message}`);
  console.log(`  error.details[].reason: ${JSON.stringify((body?.details ?? []).map((d) => d.reason).filter(Boolean))}`);
}
