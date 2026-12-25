const { test, expect } = require('@playwright/test');
const { openWithHistory, rows, howMany, button } = require('./helpers');

test('the history is still there next time, until you forget everything', async ({ page }) => {
  await openWithHistory(page);
  await howMany(page).fill('6');
  await page.reload();
  await expect(rows(page)).toHaveCount(2);
  await expect(howMany(page)).toHaveValue('6');

  await button(page, 'Settings').click();
  page.once('dialog', (dialog) => dialog.dismiss());
  await button(page, 'Forget everything').click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Forget everything').click();
  await expect(page.getByText('All gone. Nothing of yours is stored in this browser now.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Drop your Spotify history here')).toBeVisible();
});
