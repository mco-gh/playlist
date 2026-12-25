const { test, expect } = require('@playwright/test');
const { HISTORY, json, chooseFiles, openWithHistory, rows, names, howMany, button } = require('./helpers');

test('the ZIP Spotify emails is read and counted', async ({ page }) => {
  await openWithHistory(page);
  await expect(page.getByText('19 plays', { exact: true }).or(page.getByText(/^19\s*plays$/)).first()).toBeVisible();
  await expect(page.getByText(/^4\s*different songs$/)).toBeVisible();
  await expect(page.getByText(/^2021\s*listening since$/)).toBeVisible();

  await expect(howMany(page)).toHaveValue('2');
  await expect(rows(page)).toHaveText([/Blue Door.*Ana Lima · Harbor.*7 plays/, /Night Bus.*The Kites · Roofs.*6 plays/, /Slow Train.*4 plays/]);
  await howMany(page).fill('6');
  await expect.poll(() => names(page)).toEqual(['Blue Door', 'Night Bus']);
  await button(page, 'One more play').click();
  await expect.poll(() => names(page)).toEqual(['Blue Door']);
});

test('the JSON files work without the ZIP, and count once if chosen twice', async ({ page }) => {
  await page.goto('/');
  const files = Object.entries(HISTORY).filter(([path]) => path.endsWith('.json')).map(([path, rows]) => json(path.split('/').pop(), rows));
  await chooseFiles(page, ...files, files[0]);
  await expect(rows(page).first()).toHaveText(/Blue Door.*7 plays/);
});
