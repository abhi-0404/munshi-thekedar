import { expect, test, type Page } from '@playwright/test';
import {
  card,
  commitByTyping,
  haanButton,
  LINE_ALL,
  LINE_HISAAB,
  LINE_RAMESH_ADVANCE,
  openApp,
  saveAllPresentLine,
  say,
  stubSpeech,
} from './helpers.ts';

test.beforeEach(async ({ page, request }) => {
  // Every test starts from the seeded sample week with nothing marked today.
  const res = await request.post('/api/demo/reset');
  expect(res.ok()).toBeTruthy();
  await stubSpeech(page);
});

async function noHorizontalOverflow(page: Page): Promise<void> {
  const m = await page.evaluate(() => ({ scroll: document.scrollingElement?.scrollWidth ?? 0, inner: window.innerWidth }));
  expect(m.scroll, `scrollWidth ${m.scroll} vs innerWidth ${m.inner}`).toBeLessThanOrEqual(m.inner);
}

test('1. loads with status chips, 18 crew cards and no horizontal overflow at 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await openApp(page);

  const chips = page.getByRole('list', { name: 'Status' });
  await expect(chips).toContainText('Sarvam: key not set');
  await expect(chips).toContainText('Typing only');
  await expect(chips).toContainText('Server');
  await expect(page.locator('ul.grid > li.card')).toHaveCount(18);

  await noHorizontalOverflow(page); // Aaj

  await page.getByRole('tab', { name: /Hisaab/ }).click();
  await expect(page.locator('.net-amount')).toBeVisible();
  await noHorizontalOverflow(page);

  await page.getByRole('tab', { name: /Crew/ }).click();
  await expect(page.locator('.crew-item')).toHaveCount(18);
  await noHorizontalOverflow(page);

  // Also with the review panel open on Aaj.
  await page.getByRole('tab', { name: /Aaj/ }).click();
  await say(page, LINE_ALL);
  await expect(page.locator('.readback')).toBeVisible();
  await noHorizontalOverflow(page);
});

test('2. sab aaye line: 17 present, Raju absent, Suresh corrected, haan commits, reload persists', async ({ page }) => {
  await openApp(page);
  await say(page, LINE_ALL);

  await expect(page.locator('.count-full')).toContainText('17');
  await expect(page.locator('.count-absent')).toContainText('1');
  await expect(card(page, 'Raju')).toHaveClass(/card-absent/);
  await expect(card(page, 'Raju').locator('.card-now')).toHaveText('Chhutti');
  const suresh = card(page, 'Suresh');
  await expect(suresh.locator('s.card-old')).toHaveText('Aadha din');
  await expect(suresh.locator('.card-now')).toHaveText('Poora din');

  // Read-back state: Hindi read-back plus Haan / Nahi buttons, and the cards are still pending.
  await expect(page.locator('.readback')).toBeVisible();
  await expect(page.locator('.readback')).toContainText('सत्रह');
  await expect(haanButton(page)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Nahi/ })).toBeVisible();
  await expect(page.locator('.card-pending').first()).toBeVisible();

  await commitByTyping(page);
  await expect(page.locator('.count-full')).toContainText('17');

  await page.reload();
  await expect(page.locator('ul.grid > li.card')).toHaveCount(18);
  await expect(page.locator('.count-full')).toContainText('17');
  await expect(page.locator('.count-absent')).toContainText('1');
  await expect(card(page, 'Raju')).toHaveClass(/card-absent/);
  await expect(card(page, 'Suresh').locator('.card-now')).toHaveText('Poora din');
  await expect(page.locator('.card-pending')).toHaveCount(0);
});

test('2b. the Haan button also commits', async ({ page }) => {
  await openApp(page);
  await say(page, LINE_ALL);
  await expect(page.locator('.readback')).toBeVisible();
  await haanButton(page).click();
  await expect(page.locator('.saved')).toContainText('Save ho gaya');
  await page.reload();
  await expect(page.locator('.count-full')).toContainText('17');
});

test('3. Ramesh advance asks which Ramesh, "Kumar wala" resolves, advance is saved', async ({ page }) => {
  await openApp(page);
  await say(page, LINE_RAMESH_ADVANCE);

  const ask = page.locator('.ask');
  await expect(ask).toBeVisible();
  const choices = ask.locator('button.btn-choice');
  await expect(choices).toHaveCount(2);
  await expect(choices.filter({ hasText: 'Ramesh Yadav' })).toHaveCount(1);
  await expect(choices.filter({ hasText: 'Ramesh Kumar' })).toHaveCount(1);
  await expect(choices.locator('.choice-name')).toHaveText(['Ramesh Yadav', 'Ramesh Kumar']);

  await say(page, 'Kumar wala');
  await expect(page.locator('.readback')).toBeVisible();
  await expect(page.locator('.ask')).toHaveCount(0);
  await expect(card(page, 'Ramesh Kumar').locator('.badge-money')).toContainText('1,500');
  await expect(card(page, 'Ramesh Yadav').locator('.badge-money')).toHaveCount(0);

  await commitByTyping(page);
  await expect(card(page, 'Ramesh Kumar').locator('.badge-money')).toContainText('Advance');
  await expect(card(page, 'Ramesh Kumar').locator('.badge-money')).toContainText('1,500');

  await page.reload();
  await expect(card(page, 'Ramesh Kumar').locator('.badge-money')).toContainText('1,500');
});

test('3b. tapping a Ramesh button also resolves the question', async ({ page }) => {
  await openApp(page);
  await say(page, LINE_RAMESH_ADVANCE);
  await page.locator('.ask button.btn-choice', { hasText: 'Ramesh Yadav' }).click();
  await expect(page.locator('.readback')).toBeVisible();
  await expect(card(page, 'Ramesh Yadav').locator('.badge-money')).toContainText('1,500');
});

test('4. hisaab line jumps to Hisaab for Ramesh Kumar with a wa.me payslip link', async ({ page }) => {
  await openApp(page);
  // Mark today first so the week always has a positive net, whatever weekday this runs on.
  await saveAllPresentLine(page);

  await say(page, LINE_HISAAB);
  await expect(page.getByRole('tab', { name: /Hisaab/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#panel-hisaab select option:checked')).toHaveText(/Ramesh Kumar/);
  await expect(page.locator('.net')).toContainText('Dena hai');
  await expect(page.locator('.net-amount')).toHaveText(/₹[\d,]+/);

  const wa = page.getByRole('link', { name: /WhatsApp payslip/ });
  const href = await wa.getAttribute('href');
  expect(href).toBeTruthy();
  expect(href?.startsWith('https://wa.me/')).toBe(true);
  const text = new URL(href ?? '').searchParams.get('text') ?? '';
  expect(text).toContain('Ramesh Kumar');
  expect(text).toContain('Dena hai');
  expect(text).toContain('Munshi hisaab');
});

test('5a. "nahi" discards the pending entry and saves nothing', async ({ page }) => {
  await stubSpeech(page, { idleMic: true });
  await openApp(page);
  await say(page, LINE_ALL);
  await expect(page.locator('.readback')).toBeVisible();
  await expect(page.locator('.card-pending').first()).toBeVisible();

  await say(page, 'nahi');
  await expect(page.locator('.readback')).toHaveCount(0);
  await expect(page.locator('.card-pending')).toHaveCount(0);
  await expect(page.locator('.count-unmarked')).toContainText('18');

  await page.reload();
  await expect(page.locator('ul.grid > li.card')).toHaveCount(18);
  await expect(page.locator('.count-unmarked')).toContainText('18');
  await expect(page.locator('.count-full')).toHaveCount(0);
});

test('5b. gibberish gives "Samajh nahi aaya" and changes nothing', async ({ page }) => {
  await stubSpeech(page, { idleMic: true });
  await openApp(page);
  await say(page, 'xyzzy qwerty plugh');
  await expect(page.locator('.review')).toContainText('Samajh nahi aaya');
  await expect(page.locator('.readback')).toHaveCount(0);
  await expect(page.locator('.card-pending')).toHaveCount(0);
  await expect(page.locator('.count-unmarked')).toContainText('18');
});

test('5c. typing-only browser: "nahi" and gibberish never show the error panel', async ({ page }) => {
  // beforeEach already removed Web Speech (typing-only, like Firefox).
  await openApp(page);
  await say(page, LINE_ALL);
  await expect(page.locator('.readback')).toBeVisible();

  await say(page, 'nahi');
  await expect(page.locator('.readback')).toHaveCount(0);
  await expect(page.locator('.card-pending')).toHaveCount(0);
  await expect(page.locator('.status-text')).toHaveText('Theek hai, dobara likhiye ya boliye');
  // Give any (wrong) mic-reopen path time to surface an error, then check it did not.
  await page.waitForTimeout(800);
  await expect(page.locator('.error')).toHaveCount(0);
  await expect(page.getByText('Is browser mein bolna nahi chalta')).toHaveCount(0);
  await expect(page.locator('.status-text')).toHaveText('Theek hai, dobara likhiye ya boliye');

  await say(page, 'xyzzy qwerty plugh');
  await expect(page.locator('.review')).toContainText('Samajh nahi aaya');
  await expect(page.locator('.status-text')).toHaveText('Samajh nahi aaya, dobara boliye');
  await page.waitForTimeout(800);
  await expect(page.locator('.error')).toHaveCount(0);
  await expect(page.getByText('Is browser mein bolna nahi chalta')).toHaveCount(0);
  await expect(page.locator('.count-unmarked')).toContainText('18');
});
