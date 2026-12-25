const { test, expect } = require('@playwright/test');
const { openWithHistory, howMany, button } = require('./helpers');

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

test('song links can be copied without signing in', async ({ page }) => {
  await openWithHistory(page);
  await howMany(page).fill('6');
  await button(page, 'Copy song links').click();
  await expect(page.getByText(/^Copied 2 song links\./)).toBeVisible();
  // The version of Blue Door that was played most.
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('https://open.spotify.com/track/blueAlbum\nhttps://open.spotify.com/track/night');
});
