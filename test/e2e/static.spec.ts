import { expect, test } from '@playwright/test';
import { card, commitByTyping, haanButton, LINE_ALL, openApp, say, stubSpeech } from './helpers.ts';

// Served under /munshi-thekedar/ with no /api: the app must fall back to browser storage.
test.beforeEach(async ({ page }) => {
  await stubSpeech(page);
});

test('6. static mode uses "This phone only" storage and the attendance flow works', async ({ page }) => {
  const apiCalls: string[] = [];
  page.on('response', (r) => {
    if (new URL(r.url()).pathname.includes('/api/')) apiCalls.push(`${r.status()} ${r.url()}`);
  });

  await openApp(page);
  const chips = page.getByRole('list', { name: 'Status' });
  await expect(chips).toContainText('This phone only');
  await expect(chips).toContainText('Sarvam: key not set');
  expect(apiCalls.every((c) => c.startsWith('404'))).toBe(true);

  await say(page, LINE_ALL);
  await expect(page.locator('.count-full')).toContainText('17');
  await expect(card(page, 'Raju')).toHaveClass(/card-absent/);
  await expect(card(page, 'Suresh').locator('s.card-old')).toHaveText('Aadha din');
  await expect(card(page, 'Suresh').locator('.card-now')).toHaveText('Poora din');
  await expect(page.locator('.readback')).toBeVisible();
  await expect(haanButton(page)).toBeVisible();

  await commitByTyping(page);

  await page.reload();
  await expect(page.locator('ul.grid > li.card')).toHaveCount(18);
  await expect(page.locator('.count-full')).toContainText('17');
  await expect(card(page, 'Raju')).toHaveClass(/card-absent/);
  await expect(chips).toContainText('This phone only');
});
