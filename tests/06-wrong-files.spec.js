const { test, expect } = require('@playwright/test');
const { HISTORY, zip, json, chooseFiles, rows } = require('./helpers');

test('files that are not a listening history are turned down with a reason', async ({ page }) => {
  await page.goto('/');
  const error = page.getByRole('alert').filter({ visible: true });
  await chooseFiles(page, { name: 'photos.zip', mimeType: 'application/zip', buffer: Buffer.from('not a zip at all, but long enough') });
  await expect(error).toHaveText('photos.zip doesn\'t look like a ZIP file.');
  await chooseFiles(page, zip({ 'cat.jpg': 'meow' }));
  await expect(error).toContainText('No history files in there.');
  await chooseFiles(page, json('StreamingHistory_music_0.json', [{ endTime: '2024-01-01 10:00', artistName: 'Ana Lima', trackName: 'Blue Door', msPlayed: 180000 }]));
  await expect(error).toContainText('That’s Spotify’s “Account data” export');
  await chooseFiles(page, json('notes.json', [{ hello: 'there' }]));
  await expect(error).toContainText('Couldn’t find any plays in those files.');

  await chooseFiles(page, zip(HISTORY)); // the right one still works afterwards
  await expect(rows(page)).toHaveCount(3);
});
