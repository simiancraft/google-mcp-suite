// Read-only: src/sheets/COVERAGE.md on github.com at two commits, without a session. Reports the
// anchors for issue 461 inside the rendered file, follows the head's link, and screenshots the
// bullet that holds it.
// Run: PRIOR_URL=<blob permalink> HEAD_URL=<blob permalink> [CHROME_PATH=<chromium>] node coverage-link-on-github.mjs <out.png>
import { chromium } from 'playwright';
const out = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, deviceScaleFactor: 1 });
async function read(url) {
  await page.goto(url, { waitUntil: 'networkidle' });
  const body = page.locator('article.markdown-body, .markdown-body').first();
  await body.waitFor({ timeout: 30000 });
  const anchors = await body.locator('a[href$="/issues/461"]').evaluateAll((as) => as.map((a) => ({
    text: a.textContent, href: a.href,
    color: getComputedStyle(a).color, bodyColor: getComputedStyle(a.closest('li')).color,
    inBullet: a.closest('li').querySelector('strong')?.textContent ?? null,
  })));
  const plain = await body.evaluate((b) => [...b.querySelectorAll('li')].filter((li) => /#461/.test(li.textContent)).length);
  return { url, anchorsToIssue461: anchors, listItemsWhoseTextNames461: plain };
}
console.log(JSON.stringify(await read(process.env.PRIOR_URL)));
const head = await read(process.env.HEAD_URL);
console.log(JSON.stringify(head));
const link = page.locator('article.markdown-body a[href$="/issues/461"], .markdown-body a[href$="/issues/461"]').first();
const item = link.locator('xpath=ancestor::li[1]');
await item.scrollIntoViewIfNeeded();
await page.evaluate(() => window.scrollBy(0, -160));
await link.hover();
const box = await item.boundingBox();
await page.screenshot({ path: out, clip: { x: Math.max(0, box.x - 40), y: Math.max(0, box.y - 70), width: Math.min(1100, box.width + 80), height: box.height + 150 } });
await Promise.all([page.waitForURL(/\/issues\/461$/, { timeout: 30000 }), link.click()]);
await page.waitForLoadState('domcontentloaded');
console.log(JSON.stringify({ clickedThrough: page.url(), title: await page.title() }));
await browser.close();
