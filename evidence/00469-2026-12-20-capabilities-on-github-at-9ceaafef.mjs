// Screenshot of src/sheets/CAPABILITIES.md as github.com renders it at the commit under proof.
// Run: TARGET_URL=<blob permalink> node shot.mjs <out.png>
import { chromium } from 'playwright';
const url = process.env.TARGET_URL;
const out = process.argv[2];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, deviceScaleFactor: 1 });
await page.goto(url, { waitUntil: 'networkidle' });
const table = page.locator('article table, .markdown-body table').first();
await table.waitFor({ timeout: 30000 });
const box = await table.boundingBox();
const rows = await table.locator('tbody tr').count();
const firstRow = await table.locator('tbody tr').first().boundingBox();
const cells = await table.locator('tbody tr').first().locator('td').evaluateAll((tds) => tds.map((td) => Math.round(td.getBoundingClientRect().width)));
const lineLefts = await table.locator('tbody tr').first().locator('td').nth(2).evaluate((td) => {
  // Left edge of the first text after each <br>, for a kind line, a field line, and a nested field line.
  const range = document.createRange();
  const lefts = [];
  for (const br of [...td.querySelectorAll('br')].slice(5, 60)) {
    const next = br.nextSibling;
    if (next && next.nodeType === 3 && next.textContent.trim()) {
      const offset = next.textContent.search(/\S/);
      range.setStart(next, offset); range.setEnd(next, offset + 1);
      lefts.push(Math.round(range.getBoundingClientRect().left));
    }
  }
  return [...new Set(lefts)];
});
const nameTop = await table.locator('tbody tr').first().locator('td').first().locator('a').evaluate((a) => Math.round(a.getBoundingClientRect().top));
const rowTop = Math.round(firstRow.y);
const secondRowTop = Math.round((await table.locator('tbody tr').nth(1).boundingBox()).y);
const wrap = await table.evaluate((t) => { const w = t.parentElement; return { containerWidth: Math.round(w.getBoundingClientRect().width), tableScrollWidth: t.scrollWidth, pageScrollWidth: document.documentElement.scrollWidth, viewportWidth: window.innerWidth }; });
console.log(JSON.stringify({ viewport: '1440x1100', nameLinkBelowRowTop: nameTop - rowTop, secondRowBelowFirstRowTop: secondRowTop - rowTop, ...wrap }));
console.log(JSON.stringify({ url, tables: await page.locator('article table, .markdown-body table').count(), bodyRows: rows, tableWidth: Math.round(box.width), firstRowHeight: Math.round(firstRow.height), firstRowCellWidths: cells, distinctLeftEdgesOfLinesInTheCell: lineLefts }));
await table.scrollIntoViewIfNeeded();
await page.evaluate(() => window.scrollBy(0, -120));
await page.screenshot({ path: out });
await browser.close();
