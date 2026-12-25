const { test, expect } = require('@playwright/test');
const { openWithHistory, rows, button } = require('./helpers');

test('the page changes language with the history in place', async ({ page }) => {
  await openWithHistory(page);
  await button(page, 'Settings').click();
  await page.getByLabel('Language').selectOption('Français');
  await button(page, 'Terminé').click();
  await expect(page.getByText('Chansons que j’ai écoutées au moins')).toBeVisible();
  await expect(page.getByText('Blue Door')).toBeVisible();
  await page.reload();
  await expect(button(page, 'Créer la playlist')).toBeEnabled();
});
