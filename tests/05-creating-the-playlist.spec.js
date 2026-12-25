const { test, expect } = require('@playwright/test');
const { openWithHistory, howMany, button, fakeSpotify } = require('./helpers');

const ID = '0123456789abcdef0123456789abcdef';

test('connect Spotify and create the playlist', async ({ page }) => {
  const spotify = await fakeSpotify(page);
  await openWithHistory(page);
  await howMany(page).fill('4');
  await button(page, 'Make the playlist').click();
  await page.getByPlaceholder('32 letters and numbers').fill('too short');
  await button(page, 'Connect to Spotify').click();
  await expect(page.getByRole('alert').filter({ visible: true })).toContainText('A Client ID is 32 letters and numbers.');
  await page.getByPlaceholder('32 letters and numbers').fill(ID);
  await button(page, 'Connect to Spotify').click();
  await page.getByRole('link', { name: 'Agree' }).click(); // on Spotify's own page
  expect(spotify.asked.client_id).toBe(ID);
  expect(spotify.asked.scope).toBe('playlist-modify-private playlist-modify-public');

  // Back in the app, right where it left off.
  await expect(page.getByText('Connected to Spotify as Sam ✓')).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Played 4+ times');
  await page.getByLabel('Name', { exact: true }).fill('Old favorites');
  await button(page, 'Create playlist').click();
  await expect(page.getByText('“Old favorites” is in your Spotify!')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open it in Spotify' })).toHaveAttribute('href', 'https://open.spotify.com/playlist/p1');
  expect(spotify.playlists).toEqual([{ name: 'Old favorites', description: expect.any(String), public: false }]);
  expect(spotify.added).toEqual(['spotify:track:blueAlbum', 'spotify:track:night', 'spotify:track:slow']);
});

test('saying no, or Spotify saying no, is explained', async ({ page }) => {
  await fakeSpotify(page, { fail: true });
  await openWithHistory(page);
  await button(page, 'Make the playlist').click();
  await page.getByPlaceholder('32 letters and numbers').fill(ID);
  await button(page, 'Connect to Spotify').click();
  await page.getByRole('link', { name: 'Cancel' }).click();
  await expect(page.getByText('No problem, Spotify wasn’t connected.')).toBeVisible();

  await button(page, 'Make the playlist').click();
  await button(page, 'Connect to Spotify').click(); // the Client ID is remembered
  await page.getByRole('link', { name: 'Agree' }).click();
  await button(page, 'Create playlist').click();
  await expect(page.getByRole('alert').filter({ visible: true })).toContainText('Spotify wouldn’t create the playlist:');
  await expect(button(page, 'Create playlist')).toBeEnabled(); // to try again
});
