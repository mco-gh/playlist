const { test, expect } = require('@playwright/test');
const { button, rows, howMany } = require('./helpers');

test('the sample data shows how it works, up to making the playlist', async ({ page }) => {
  await page.goto('/');
  await button(page, '✨ Try it with sample data').click();
  await expect(page.getByText('✨ This is made-up sample data.')).toBeVisible();
  const songs = async () => {
    const n = await howMany(page).inputValue();
    const plays = (await rows(page).allTextContents()).map((row) => Number(row.match(/([\d,]+)\s*plays?\s*$/)[1].replace(',', '')));
    expect(plays.every((x) => x >= Number(n))).toBe(true);
    expect(plays).toEqual([...plays].sort((a, b) => b - a)); // most played first
    return plays.length;
  };
  const before = await songs(); // starts at a number that gives about 100
  expect(before).toBeGreaterThanOrEqual(90);
  expect(before).toBeLessThanOrEqual(130);
  await howMany(page).fill('60');
  const fewer = await songs();
  expect(fewer).toBeLessThan(before);
  await button(page, 'One more play').click();
  await expect(howMany(page)).toHaveValue('61');
  await page.getByRole('slider', { name: 'Minimum number of plays' }).fill('1000'); // the most-played song's own number
  await expect.poll(() => songs()).toBeGreaterThanOrEqual(1);
  await expect.poll(() => songs()).toBeLessThan(5);

  await button(page, 'Make the playlist').click();
  await expect(page.getByText(/^These sample songs are made up/)).toBeVisible();
  await button(page, 'Close').click();
  await button(page, 'Use my real history').click();
  await expect(page.getByText('Drop your Spotify history here')).toBeVisible();
});
