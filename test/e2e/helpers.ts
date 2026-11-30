import { expect, type Locator, type Page } from '@playwright/test';

export const LINE_ALL = 'Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din... nahi nahi, Suresh poora din.';
export const LINE_RAMESH_ADVANCE = 'Ramesh ko dedh hazaar advance diya.';
export const LINE_HISAAB = 'Ramesh Kumar ka hafte ka hisaab.';
export const LINE_KAL_RAJU = 'Kal Raju aadha din aaya tha.';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n: number): string => String(n).padStart(2, '0');

/** The local date `n` days from now as YYYY-MM-DD (n = -1 is yesterday), the same clock the app uses. */
export function isoOffset(n: number, from: Date = new Date()): string {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + n);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** "Sat 28 Nov", written independently of the app's helper. */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${DOW[new Date(y, m - 1, d).getDay()]} ${d} ${MON[m - 1]}`;
}

/**
 * Makes the page deterministic in headless Chromium: speechSynthesis resolves quickly (so read-backs finish)
 * and Web Speech recognition is removed (so the app is typing-only), unless `idleMic` asks for a recogniser
 * that opens but never hears anything (the state a real phone is in while it waits for you to speak).
 */
export async function stubSpeech(page: Page, opts: { idleMic?: boolean } = {}): Promise<void> {
  await page.addInitScript((idleMic: boolean) => {
    const synth = {
      speaking: false,
      pending: false,
      paused: false,
      onvoiceschanged: null,
      getVoices: () => [],
      speak(u: { onend?: (() => void) | null }) {
        setTimeout(() => u.onend?.(), 30);
      },
      cancel() {},
      pause() {},
      resume() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => true,
    };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    const w = window as unknown as Record<string, unknown>;
    if (idleMic) {
      class IdleRecognition {
        lang = '';
        continuous = false;
        interimResults = false;
        maxAlternatives = 1;
        onresult: unknown = null;
        onerror: unknown = null;
        onend: unknown = null;
        start() {}
        stop() {
          setTimeout(() => (this.onend as (() => void) | null)?.(), 0);
        }
        abort() {}
      }
      w.SpeechRecognition = IdleRecognition;
      w.webkitSpeechRecognition = IdleRecognition;
    } else {
      w.SpeechRecognition = undefined;
      w.webkitSpeechRecognition = undefined;
    }
  }, !!opts.idleMic);
}

/** Opens the app and waits until the crew has loaded. */
export async function openApp(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Munshi', level: 1 })).toBeVisible();
  await expect(page.locator('ul.grid > li.card')).toHaveCount(18);
}

/** Types a line into the box and presses Send. */
export async function say(page: Page, text: string): Promise<void> {
  await page.locator('#typed').fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
}

export function card(page: Page, name: string): Locator {
  return page.locator('ul.grid > li.card').filter({ has: page.locator('.card-name', { hasText: name }) });
}

export const haanButton = (page: Page): Locator => page.getByRole('button', { name: /^Haan, save/ });

/** Waits for the read-back and the Haan button, then commits by typing "haan" into the box. */
export async function commitByTyping(page: Page): Promise<void> {
  await expect(page.locator('.readback')).toBeVisible();
  await expect(haanButton(page)).toBeEnabled();
  await say(page, 'haan');
  await expect(page.locator('.saved')).toContainText('Save ho gaya');
}

/** Runs the first demo line end to end: type it, check the cards, commit with "haan". */
export async function saveAllPresentLine(page: Page): Promise<void> {
  await say(page, LINE_ALL);
  await expect(page.locator('.count-full')).toContainText('17');
  await commitByTyping(page);
  await page.getByRole('button', { name: 'Theek hai' }).click();
  await expect(page.locator('.review')).toHaveCount(0);
}
