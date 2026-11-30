import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import {
  card,
  commitByTyping,
  haanButton,
  isoOffset,
  LINE_KAL_RAJU,
  openApp,
  saveAllPresentLine,
  say,
  shortDate,
  stubSpeech,
} from './helpers.ts';

// "Kal" / "parso" entries. The describe blocks marked ENGINE type real sentences, so they need the parser to
// understand dayOffset / dayIssue (src/engine, owned by the engine agent). The first block does not.

interface ApiEntry {
  id: string;
  date: string;
  action: { kind: string; workerId: string; days?: number; amount?: number };
  transcript: string;
  createdAt: string;
}

async function entriesOn(request: APIRequestContext, from?: string, to?: string): Promise<ApiEntry[]> {
  const q = new URLSearchParams();
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  const qs = q.toString();
  const res = await request.get(`/api/entries${qs ? `?${qs}` : ''}`);
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as ApiEntry[];
}

/** Attendance per date for one worker, the way the hisaab reads it: the latest createdAt of a date wins. */
function latestDays(entries: ApiEntry[], workerId: string): Map<string, number> {
  const best = new Map<string, ApiEntry>();
  for (const e of entries) {
    if (e.action.workerId !== workerId || e.action.kind !== 'attendance') continue;
    const cur = best.get(e.date);
    if (!cur || e.createdAt >= cur.createdAt) best.set(e.date, e);
  }
  return new Map([...best].map(([d, e]) => [d, e.action.days ?? 0]));
}

test.beforeEach(async ({ page, request }) => {
  const res = await request.post('/api/demo/reset');
  expect(res.ok()).toBeTruthy();
  await stubSpeech(page);
});

async function noHorizontalOverflow(page: Page): Promise<void> {
  const m = await page.evaluate(() => ({ scroll: document.scrollingElement?.scrollWidth ?? 0, inner: window.innerWidth }));
  expect(m.scroll, `scrollWidth ${m.scroll} vs innerWidth ${m.inner}`).toBeLessThanOrEqual(m.inner);
}

const todayHeading = (page: Page) => page.locator('#panel-aaj .section-title');
const dayBadge = (page: Page) => page.getByTestId('day-badge');

test.describe('example line, questions and API', () => {
  test('P1. there is no demo section, and one tap on the example line shows the read-back without saving', async ({ page, request }) => {
    await openApp(page);
    await expect(page.getByText('Demo', { exact: true })).toHaveCount(0);
    const before = (await entriesOn(request)).length;
    await page.locator('.example').click();
    await expect(page.locator('.readback')).toBeVisible();
    await expect(page.locator('.count-full')).toContainText('17');
    expect((await entriesOn(request)).length).toBe(before);
  });

  test('P3. a question is answered and saves nothing; an unknown name can be added to the crew', async ({ page, request }) => {
    await openApp(page);
    const before = (await entriesOn(request)).length;
    await say(page, 'Raju aaya kya?');
    await expect(page.locator('.answer')).not.toBeEmpty();
    await expect(page.locator('.readback')).toHaveCount(0);
    await say(page, 'आज कौन नहीं आया');
    await expect(page.locator('.answer')).not.toBeEmpty();
    await say(page, 'Abhishek aaya');
    await page.getByRole('button', { name: /Abhishek ko jodiye/ }).click();
    await expect(page.getByRole('heading', { name: 'Naya mazdoor' })).toBeVisible();
    await expect(page.locator('.form input').first()).toHaveValue('Abhishek');
    expect((await entriesOn(request)).length).toBe(before);
  });

  test('P4. on a laptop the speaking panel is on the right, full height, and never moves', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 900, 'laptop layout only');
    await openApp(page);
    const boxes = async () => {
      await page.waitForTimeout(700); // entrance animations are over
      return Promise.all(['.voice', '.voice .mic', '#typed'].map((q) => page.locator(q).boundingBox()));
    };
    const idle = await boxes();
    const view = page.viewportSize()!;
    const main = (await page.locator('.main').boundingBox())!;
    expect(idle[0]!.x).toBeGreaterThan(main.x + main.width - 1);
    expect(idle[0]!.y + idle[0]!.height).toBeGreaterThan(view.height - 30);
    await say(page, 'Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din... nahi nahi, Suresh poora din.');
    await expect(page.locator('.readback')).toBeVisible();
    expect(await boxes()).toEqual(idle);
    await commitByTyping(page);
    expect(await boxes()).toEqual(idle);
    await page.getByRole('tab', { name: /Hisaab/ }).click();
    expect(await boxes()).toEqual(idle);
  });

  test('P2. the API accepts yesterday and the day before, and refuses a date two days ahead', async ({ request }) => {
    const post = (date: string) =>
      request.post('/api/entries', {
        data: { entries: [{ date, action: { kind: 'attendance', workerId: 'w04', days: 0.5 }, transcript: LINE_KAL_RAJU, source: 'typed' }] },
      });
    expect((await post(isoOffset(-1))).status()).toBe(201);
    expect((await post(isoOffset(-2))).status()).toBe(201);
    expect((await post(isoOffset(1))).status()).toBe(201);
    const late = await post(isoOffset(2));
    expect(late.status()).toBe(400);
    expect(((await late.json()) as { details: string[] }).details.join(' ')).toContain('date');
    expect((await post('2026-02-30')).status()).toBe(400);
  });
});

test.describe('ENGINE: kal and parso entries', () => {
  test('1. "Kal Raju aadha din" shows the Kal badge and that day\'s cards, saves to yesterday, today stays as it was', async ({ page, request }) => {
    const kal = isoOffset(-1);
    await openApp(page);
    await saveAllPresentLine(page); // today is marked, so "today unchanged" means something
    const todayGrid = await page.locator('ul.grid').innerText();
    const todayRows = (await entriesOn(request, isoOffset(0), isoOffset(0))).length;
    expect(todayRows).toBeGreaterThan(0);
    await expect(todayHeading(page)).toContainText('Aaj ki hazri');

    await say(page, LINE_KAL_RAJU);
    await expect(dayBadge(page)).toContainText(`Kal, ${shortDate(kal)}`);
    await expect(dayBadge(page)).toHaveAttribute('role', 'status');
    await expect(dayBadge(page)).toContainText('aaj ki nahi'); // the screen reader wording
    await expect(page.locator('.readback')).toBeVisible();
    await expect(todayHeading(page)).toContainText('Kal ki hazri');
    await expect(todayHeading(page)).toContainText(shortDate(kal));
    // Yesterday's seeded value is shown struck through, the new one next to it; the rest of yesterday is as seeded.
    const raju = card(page, 'Raju');
    await expect(raju.locator('s.card-old')).toHaveText('Poora din');
    await expect(raju.locator('.card-now')).toHaveText('Aadha din');
    await expect(raju).toHaveClass(/card-pending/);
    await expect(card(page, 'Sunita').locator('.card-now')).toHaveText('Aadha din');
    await expect(card(page, 'Suresh').locator('.card-now')).toHaveText('Poora din');
    await expect(page.locator('.count-half')).toContainText('2'); // Sunita (seeded) and Raju

    await commitByTyping(page);
    await expect(page.locator('.saved')).toContainText(`Kal, ${shortDate(kal)}`);
    await page.getByRole('button', { name: 'Theek hai' }).click();
    await expect(page.locator('.review')).toHaveCount(0);
    await expect(todayHeading(page)).toContainText('Aaj ki hazri');
    expect(await page.locator('ul.grid').innerText()).toBe(todayGrid);

    // The ledger: the new mark is yesterday's, today has only the first line's entries, Ramesh Kumar is untouched.
    const onKal = (await entriesOn(request, kal, kal)).filter((e) => e.action.workerId === 'w04');
    expect(onKal).toHaveLength(2);
    expect(onKal.at(-1)?.action.days).toBe(0.5);
    expect(onKal.at(-1)?.transcript).toBe(LINE_KAL_RAJU);
    const onToday = await entriesOn(request, isoOffset(0), isoOffset(0));
    expect(onToday).toHaveLength(todayRows);
    expect(onToday.every((e) => !e.transcript.startsWith('Kal'))).toBe(true);
    const ramesh = latestDays(await entriesOn(request, isoOffset(-5), isoOffset(-1)), 'w02');
    expect([...ramesh.values()].reduce((a, b) => a + b, 0)).toBe(5.5);

    await page.reload();
    await expect(todayHeading(page)).toContainText('Aaj ki hazri');
    expect(await page.locator('ul.grid').innerText()).toBe(todayGrid);
  });

  test('2. "Parso" shows the Parso badge and saves two days back', async ({ page, request }) => {
    const parso = isoOffset(-2);
    await openApp(page);
    await say(page, 'Parso Pappu ki dedh hazri.');
    await expect(dayBadge(page)).toContainText(`Parso, ${shortDate(parso)}`);
    await expect(todayHeading(page)).toContainText('Parso ki hazri');
    await expect(card(page, 'Pappu').locator('.card-now')).toHaveText('Dedh din');
    await expect(card(page, 'Pappu').locator('s.card-old')).toHaveText('Poora din');
    await commitByTyping(page);
    await expect(page.locator('.saved')).toContainText(`Parso, ${shortDate(parso)}`);
    const rows = (await entriesOn(request, parso, parso)).filter((e) => e.action.workerId === 'w05');
    expect(rows.at(-1)?.action.days).toBe(1.5);
    expect(await entriesOn(request, isoOffset(0), isoOffset(0))).toHaveLength(0);
  });

  test('3. the day survives the "kaun sa Ramesh" question', async ({ page, request }) => {
    const kal = isoOffset(-1);
    await openApp(page);
    await say(page, 'Kal Ramesh ko dedh hazaar advance diya.');
    await expect(page.locator('.ask')).toBeVisible();
    await expect(dayBadge(page)).toContainText(`Kal, ${shortDate(kal)}`);
    await page.locator('.ask button.btn-choice', { hasText: 'Ramesh Kumar' }).click();
    await expect(page.locator('.readback')).toBeVisible();
    await expect(dayBadge(page)).toContainText(`Kal, ${shortDate(kal)}`);
    await expect(card(page, 'Ramesh Kumar').locator('.badge-money')).toContainText('1,500');
    await commitByTyping(page);
    const adv = (await entriesOn(request, kal, kal)).filter((e) => e.action.kind === 'advance');
    expect(adv).toHaveLength(1);
    expect(adv[0].action).toMatchObject({ workerId: 'w02', amount: 1500 });
    expect(await entriesOn(request, isoOffset(0), isoOffset(0))).toHaveLength(0);
  });

  test('4. "nahi" throws the day away: the next line without a day is today', async ({ page, request }) => {
    await stubSpeech(page, { idleMic: true });
    await openApp(page);
    await say(page, LINE_KAL_RAJU);
    await expect(dayBadge(page)).toBeVisible();
    await say(page, 'nahi');
    await expect(page.locator('.readback')).toHaveCount(0);
    await expect(dayBadge(page)).toHaveCount(0);
    await say(page, 'Raju aadha din aaya tha.');
    await expect(page.locator('.readback')).toBeVisible();
    await expect(dayBadge(page)).toHaveCount(0);
    await expect(todayHeading(page)).toContainText('Aaj ki hazri');
    await commitByTyping(page);
    const today = await entriesOn(request, isoOffset(0), isoOffset(0));
    expect(today).toHaveLength(1);
    expect(today[0].action).toMatchObject({ workerId: 'w04', days: 0.5 });
  });

  test('5. a mixed or a coming day shows the instruction, saves nothing and leaves the box usable', async ({ page, request }) => {
    await openApp(page);
    for (const line of ['Kal aur parso dono din Raju aadha din aaya tha.', 'Raju kal se nahi aayega.']) {
      await say(page, line);
      const warn = page.locator('.review .warn');
      await expect(warn).toBeVisible();
      await expect(warn.locator('[lang="hi"]')).not.toBeEmpty();
      await expect(page.locator('.readback')).toHaveCount(0);
      await expect(haanButton(page)).toHaveCount(0);
      await expect(dayBadge(page)).toHaveCount(0);
      await expect(page.locator('.card-pending')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Mic chalu karo/ })).toBeEnabled();
      await expect(page.locator('#typed')).toBeEnabled();
    }
    expect(await entriesOn(request)).toHaveLength(90);

    // A good line right after works as normal.
    await say(page, LINE_KAL_RAJU);
    await expect(dayBadge(page)).toContainText(`Kal, ${shortDate(isoOffset(-1))}`);
    await expect(page.locator('.review .warn')).toHaveCount(0);
  });

  test('6. a failed save keeps the day: "Dobara try karo" sends yesterday again', async ({ page, request }) => {
    const kal = isoOffset(-1);
    const bodies: { entries: { date: string }[] }[] = [];
    await page.route('**/api/entries', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      bodies.push(JSON.parse(route.request().postData() ?? '{}'));
      if (bodies.length === 1) return route.abort('timedout');
      return route.continue();
    });
    await openApp(page);
    await say(page, LINE_KAL_RAJU);
    await expect(page.locator('.readback')).toBeVisible();
    await expect(haanButton(page)).toBeEnabled();
    await haanButton(page).click();
    await expect(page.locator('.error')).toContainText('Server se jawab nahi aaya');
    await expect(dayBadge(page)).toContainText(`Kal, ${shortDate(kal)}`);
    await page.getByRole('button', { name: 'Dobara try karo' }).click();
    await expect(page.locator('.saved')).toContainText(`Kal, ${shortDate(kal)}`);
    expect(bodies).toHaveLength(2);
    expect(bodies.map((b) => b.entries[0].date)).toEqual([kal, kal]);
    const onKal = (await entriesOn(request, kal, kal)).filter((e) => e.action.workerId === 'w04');
    expect(onKal).toHaveLength(2); // the seeded day plus the one mark that went through
    expect(await entriesOn(request, isoOffset(0), isoOffset(0))).toHaveLength(0);
  });

  test('7. the day is the one at parse time, even if midnight passes before "haan"', async ({ page, request }) => {
    const now = new Date();
    const kal = isoOffset(-1, now);
    await page.clock.install({ time: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 50) });
    await openApp(page);
    await say(page, LINE_KAL_RAJU);
    await expect(dayBadge(page)).toContainText(`Kal, ${shortDate(kal)}`);
    await expect(page.locator('.readback')).toBeVisible();
    await expect(haanButton(page)).toBeEnabled();
    // Past midnight: the app's "today" moves on (its minute timer fires), the pending review must not.
    await page.clock.fastForward(75_000);
    await expect(dayBadge(page)).toContainText(`Kal, ${shortDate(kal)}`);
    await haanButton(page).click();
    await expect(page.locator('.saved')).toContainText(`Kal, ${shortDate(kal)}`);
    const onKal = (await entriesOn(request, kal, kal)).filter((e) => e.action.workerId === 'w04');
    expect(onKal.at(-1)?.action.days).toBe(0.5);
    expect(onKal.at(-1)?.transcript).toBe(LINE_KAL_RAJU);
  });

  test('8. at 360px the badge fits without sideways scrolling and the card grid is still two columns', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await openApp(page);
    await say(page, 'Parso Pappu ki dedh hazri.');
    await expect(dayBadge(page)).toBeVisible();
    const box = await dayBadge(page).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(360);
    await noHorizontalOverflow(page);
    await expect(page.locator('ul.grid > li.card')).toHaveCount(18);
  });

  test('9. the rest of the crew filled in as absent shows as red cards and a short review', async ({ page }) => {
    await openApp(page);
    await say(page, 'Kal sirf Raju aur Pappu aaye, baaki sab chhutti.');
    await expect(dayBadge(page)).toBeVisible();
    await expect(page.locator('.readback')).toBeVisible();
    await expect(card(page, 'Raju').locator('.card-now')).toHaveText('Poora din');
    await expect(card(page, 'Suresh')).toHaveClass(/card-absent/);
    await expect(page.locator('ul.grid > li.card-absent')).toHaveCount(16);
    // The review itself is one read-back paragraph and two buttons, not a line per worker.
    const reviewHeight = await page.locator('.review').evaluate((el) => el.getBoundingClientRect().height);
    expect(reviewHeight).toBeLessThan(500);
  });
});
