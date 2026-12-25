const { test, expect } = require('@playwright/test');
const { openWithHistory, rows, names, howMany, button } = require('./helpers');

const countBy = (page, name) => page.locator('label').filter({ hasText: new RegExp(`^${name}$`) }).click();

test('plays can be counted by album or artist, each with its own number', async ({ page }) => {
  await openWithHistory(page);
  await howMany(page).fill('5');
  await countBy(page, 'Albums');
  await expect(rows(page)).toHaveText([/Harbor.*Ana Lima · 2 songs.*9 plays/, /Roofs.*7 plays/, /Blue Door \(Single\).*2 plays/]);
  await howMany(page).fill('3');
  await expect.poll(() => names(page)).toEqual(['Harbor', 'Roofs']);
  await expect(page.getByText(/^4 songs for the playlist/)).toBeVisible();
  await countBy(page, 'Artists');
  await expect(rows(page)).toHaveText([/Ana Lima.*top song “Blue Door”.*11 plays/, /The Kites.*7 plays/]);
  await countBy(page, 'Songs');
  await expect(howMany(page)).toHaveValue('5');
});

test('you decide what counts as a play and as the same song', async ({ page }) => {
  await openWithHistory(page);
  await button(page, 'Settings').click();
  await page.locator('label').filter({ hasText: 'Only count plays of 30 seconds or more' }).click();
  await page.locator('label').filter({ hasText: 'Treat versions of a song as one' }).click();
  await button(page, 'Done').click();
  await expect(rows(page)).toHaveText([/Night Bus.*6 plays/, /Blue Door.*Harbor.*5 plays/, /Slow Train.*5 plays/, /Blue Door.*Single.*2 plays/]);
});
