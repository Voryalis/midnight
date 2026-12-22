'use strict';
// Export the same vector mark used by the settings page at Chromium toolbar sizes.
const { chromium } = require('playwright');
const fs = require('node:fs');
(async () => {
  const svg = fs.readFileSync('extension/index.html', 'utf8').match(/<svg[\s\S]*?<\/svg\s*>/)[0];
  const browser = await chromium.launch({ executablePath: process.env.SHELL_CHROME || undefined });
  try {
    const page = await browser.newPage();
    await page.setContent(
      '<style>body{margin:0}svg{width:100%;height:100%;display:block}</style>' + svg
    );
    for (const n of [16, 32, 48, 128]) {
      await page.setViewportSize({ width: n, height: n });
      await page.screenshot({ path: 'extension/icon' + n + '.png', omitBackground: true });
    }
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
