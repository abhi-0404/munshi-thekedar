import { expect, test } from '@playwright/test';
import { card, commitByTyping, haanButton, isoOffset, LINE_ALL, LINE_KAL_RAJU, openApp, say, shortDate, stubSpeech } from './helpers.ts';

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

// ENGINE: needs the parser to understand "kal" (dayOffset).
test('6b. static mode saves "kal" to yesterday in browser storage and leaves today alone', async ({ page }) => {
  const kal = isoOffset(-1);
  await openApp(page);
  await say(page, LINE_KAL_RAJU);
  await expect(page.getByTestId('day-badge')).toContainText(`Kal, ${shortDate(kal)}`);
  await expect(card(page, 'Raju').locator('.card-now')).toHaveText('Aadha din');
  await commitByTyping(page);
  await expect(page.locator('.saved')).toContainText(`Kal, ${shortDate(kal)}`);

  const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem('munshi.entries.v1') ?? '[]') as { date: string; action: { workerId: string; days?: number }; createdAt: string }[]);
  const raju = stored.filter((e) => e.date === kal && e.action.workerId === 'w04');
  expect(raju.length).toBe(2);
  expect(raju.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)?.action.days).toBe(0.5);
  expect(stored.some((e) => e.date === isoOffset(0))).toBe(false);

  await page.reload();
  await expect(page.locator('.count-unmarked')).toContainText('18');
});
