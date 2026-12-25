const { test, expect } = require('@playwright/test');
const { openWithHistory, rows, button } = require('./helpers');

test.use({ serviceWorkers: 'allow' });

test('after one visit a history can be read without a network', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready); // the offline copy is saved
  await context.setOffline(true);
  await openWithHistory(page);
  await expect(rows(page)).toHaveCount(3);
  await button(page, 'Settings').click(); // a language never used before works too
  await page.getByLabel('Language').selectOption('Français');
  await expect(button(page, 'Terminé')).toBeVisible();
});
