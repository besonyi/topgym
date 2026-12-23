import type { Page } from '@playwright/test';
import { addPerson, expect, signInFirst, test } from './test';

const BENCH = 'Barbell Bench Press';
const PULL_UPS = 'Pull Ups';
const RAISE = 'Dumbbell Lateral Raise';
const OTHER_RAISE = 'Cable Front Raise';

// The second person looks for what the first one left.
test.describe.configure({ mode: 'serial' });
let left: { program: string; workout: string };

/** Asks the API as the app on this page does. */
const get = (page: Page, path: string) =>
  page.evaluate(async (path) => {
    const response = await fetch(path);
    return { status: response.status, body: await response.json() };
  }, path);

/** Searches for an exercise in the sheet that is open and picks it. */
async function pick(page: Page, name: string) {
  await page.getByRole('searchbox', { name: 'Search' }).fill(name);
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).first().click();
}

/** Adds an exercise to the program; `fill` sets what differs from the suggestion. */
async function addBlock(page: Page, name: string, fill: (sheet: ReturnType<Page['getByRole']>) => Promise<void>) {
  await page.getByRole('button', { name: 'Add exercise to Day A' }).click();
  await pick(page, name);
  const sheet = page.getByRole('dialog', { name });
  await fill(sheet);
  await sheet.getByRole('button', { name: 'Done' }).click();
  await expect(sheet).toBeHidden();
}

/** The large button ignores a tap that comes too soon after the screen changed (`useSettled`). */
async function tapMain(page: Page, name: string) {
  await page.waitForTimeout(700);
  await page.getByRole('button', { name, exact: true }).click();
}

const loggedSets = (page: Page) => page.getByRole('list', { name: 'Logged sets' }).getByRole('button');
const exercise = (page: Page, name: string) => page.getByRole('heading', { level: 2, name });

/** Logs a set and waits until the API has it. */
async function logSet(page: Page, reps: number) {
  await page.getByLabel('Reps', { exact: true }).fill(String(reps));
  const saved = page.waitForResponse((response) => response.request().method() === 'PUT' && response.ok());
  await tapMain(page, 'Log set');
  await saved;
}

test('a new person plans and does a workout, and the targets rise', async ({ page, baseURL }) => {
  const response = await page.goto('/');
  // Without it, `problems` would find nothing.
  expect(response!.headers()['content-security-policy']).toContain("default-src 'none'");

  await test.step('the admin makes an account, and its person chooses a password', async () => {
    await signInFirst(page, await addPerson(page));
  });

  await test.step('builds a program', async () => {
    await page.getByRole('link', { name: 'Create a program' }).click();
    await page.getByLabel('Program name').fill('Upper body');
    await addBlock(page, BENCH, async (sheet) => {
      await sheet.getByLabel('Weight, kg', { exact: true }).fill('60');
    });
    await addBlock(page, PULL_UPS, async (sheet) => {
      await sheet.getByLabel('Sets', { exact: true }).fill('2');
      await sheet.getByLabel('Reps from', { exact: true }).fill('5');
      await sheet.getByLabel('Reps to', { exact: true }).fill('8');
      await sheet.getByRole('radio', { name: 'Reps only' }).check();
      await expect(sheet.getByText('Do 8 reps in all 2 sets: next time 6–9 reps.')).toBeVisible();
    });
    await addBlock(page, RAISE, async (sheet) => {
      await sheet.getByLabel('Sets', { exact: true }).fill('1');
      await sheet.getByLabel('Weight, kg', { exact: true }).fill('10');
    });
    await page.getByRole('button', { name: 'Save program' }).click();
    await page.getByRole('button', { name: 'Activate' }).click();
    await page.getByRole('link', { name: 'Home' }).click();
    await expect(page.getByText('60 kg', { exact: true })).toBeVisible();
    await expect(page.getByText('2 × 5–8')).toBeVisible();
  });

  await page.getByRole('button', { name: 'Start Day A' }).click();
  await expect(exercise(page, BENCH)).toBeVisible();

  await test.step('logs a set', async () => {
    await expect(page.getByLabel('Weight, kg', { exact: true })).toHaveValue('60');
    await logSet(page, 12);
    await expect(page.getByRole('button', { name: 'Set 1: 60 kg × 12. Change', exact: true })).toBeVisible();
  });

  await test.step('loses the connection while a set is saved, and it is there once', async () => {
    let stored = 0;
    // The API gets the set, but its answer never arrives.
    await page.route('**/api/workouts/*/sets/*', async (route) => {
      const answer = await route.fetch();
      if (answer.ok()) stored++;
      await route.abort();
    });
    await page.getByLabel('Reps', { exact: true }).fill('12');
    await tapMain(page, 'Log set');
    await expect(page.getByRole('alert').filter({ hasText: `Not saved: ${BENCH}, 60 kg × 12` })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Set 2: 60 kg × 12. Change. Not saved' })).toBeVisible();
    expect(stored).toBeGreaterThan(0);

    await page.unroute('**/api/workouts/*/sets/*');
    // The app also tries again by itself, and then there may be nothing left to tap.
    const retry = page.getByRole('button', { name: 'Retry' });
    await expect(async () => {
      if (await retry.isVisible()) await retry.click({ timeout: 1000 });
      const saved = page.getByRole('button', { name: 'Set 2: 60 kg × 12. Change', exact: true });
      await expect(saved).toBeVisible({ timeout: 1000 });
    }).toPass();
    const { body } = await get(page, '/api/workouts/current');
    expect(body.blocks[0].sets).toHaveLength(2);
  });

  await test.step('goes on after a reload', async () => {
    await page.reload();
    await expect(exercise(page, BENCH)).toBeVisible();
    await expect(loggedSets(page)).toHaveCount(2);
    await expect(page.getByText('Set 3 of 3')).toBeVisible();
  });

  await test.step('keeps a set that is not saved when the app is closed, and saves it later', async () => {
    const notSaved = page.getByRole('alert').filter({ hasText: `Not saved: ${BENCH}, 60 kg × 12` });
    await page.route('**/api/workouts/*/sets/*', (route) => route.abort());
    await page.getByLabel('Reps', { exact: true }).fill('12');
    await tapMain(page, 'Log set');
    await expect(notSaved).toBeVisible();
    await page.reload();
    await expect(notSaved).toBeVisible();
    expect((await get(page, '/api/workouts/current')).body.blocks[0].sets).toHaveLength(2);

    // Opened again with a connection, it saves the set by itself.
    await page.unroute('**/api/workouts/*/sets/*');
    await page.reload();
    await expect(exercise(page, PULL_UPS)).toBeVisible();
    await expect(notSaved).toBeHidden();
    await expect
      .poll(async () => (await get(page, '/api/workouts/current')).body.blocks[0].sets.length)
      .toBe(3);
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  });

  await test.step('has the same sets in two tabs, and none comes back that was deleted in one', async () => {
    const other = await page.context().newPage();
    const SETS = '**/api/workouts/*/sets/*';
    const notSaved = (tab: Page) => tab.getByRole('alert').filter({ hasText: `Not saved: ${PULL_UPS}` });
    const setsOf = async () => (await get(page, '/api/workouts/current')).body.blocks[1].sets;
    for (const tab of [page, other]) await tab.route(SETS, (route) => route.abort());
    await other.goto('/settings');
    await expect(other.getByRole('button', { name: 'Sign out' })).toBeVisible();

    await page.getByLabel('Reps', { exact: true }).fill('7');
    await tapMain(page, 'Log set');
    await expect(notSaved(page)).toBeVisible();
    // Opened before the set was logged, it knows of it all the same.
    await other.getByRole('button', { name: 'Sign out' }).click();
    await expect(other.getByRole('dialog')).toContainText('1 set is not saved yet.');
    await other.getByRole('button', { name: 'Stay signed in' }).click();

    await other.unroute(SETS);
    await other.goto('/workout');
    await expect.poll(async () => (await setsOf()).length).toBe(1);
    await other.getByRole('button', { name: /^Set 1: 7/ }).click();
    await other.getByRole('button', { name: 'Delete this set' }).click();
    await expect.poll(setsOf).toEqual([]);

    await page.unroute(SETS);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(notSaved(page)).toBeHidden();
    await expect(loggedSets(page)).toHaveCount(0);
    expect(await setsOf()).toEqual([]);
    await other.close();
  });

  await test.step('does the next exercise', async () => {
    await logSet(page, 8);
    await logSet(page, 8);
  });

  await test.step('swaps the last exercise for today', async () => {
    await expect(exercise(page, RAISE)).toBeVisible();
    await page.getByRole('button', { name: `Change ${RAISE}` }).click();
    await page.getByRole('button', { name: 'Swap exercise' }).click();
    await pick(page, OTHER_RAISE);
    const sheet = page.getByRole('dialog', { name: `Swap ${RAISE}` });
    await expect(sheet.getByRole('radio', { name: 'Only today' })).toBeChecked();
    await sheet.getByRole('button', { name: 'Swap', exact: true }).click();
    await expect(exercise(page, OTHER_RAISE)).toBeVisible();
    await page.getByLabel('Weight, kg', { exact: true }).fill('7,5');
    await logSet(page, 12);
    await expect(page.getByRole('button', { name: 'Set 1: 7.5 kg × 12. Change', exact: true })).toBeVisible();
  });

  await test.step('finishes, and sees the new targets', async () => {
    await tapMain(page, 'Finish workout');
    await expect(page).toHaveURL(/\/history\/[0-9a-f-]{36}$/);
    await expect(page.getByText(`${BENCH} went up to 62.5 kg`, { exact: true })).toBeVisible();
    await expect(page.getByText(`${PULL_UPS} went up to 2 × 6–9`, { exact: true })).toBeVisible();
    const workout = page.url().slice(baseURL!.replace(/\/$/, '').length);

    await page.getByRole('link', { name: 'Home' }).click();
    await expect(page.getByText(/^Week 2 of/)).toBeVisible();
    const blocks = page.getByRole('listitem');
    await expect(blocks.filter({ hasText: BENCH })).toContainText('62.5 kg');
    await expect(blocks.filter({ hasText: PULL_UPS })).toContainText('2 × 6–9');
    // Swapped only for that day, so it stays as it was.
    await expect(blocks.filter({ hasText: RAISE })).toContainText('10 kg');

    const { body } = await get(page, '/api/programs');
    left = { workout, program: `/programs/${body.programs[0].id}` };
  });
});

test('a second person sees nothing of the first', async ({ page }) => {
  await signInFirst(page, await addPerson(page));

  await page.getByRole('link', { name: 'Past workouts' }).click();
  await expect(page.getByText('Every workout you finish shows up here, with its sets.')).toBeVisible();
  await page.goto('/programs');
  await expect(page.getByText('A program lists your workouts for some weeks.')).toBeVisible();
  await page.goto('/exercises/barbell-bench-press');
  await expect(page.getByText('Nothing yet. Once you finish a workout with this exercise')).toBeVisible();
  await page.goto('/people');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();

  // Not even with the address.
  await page.goto(left.program);
  await expect(page.getByText('This no longer exists.').or(page.getByText('This page does not exist'))).toBeVisible();
  await page.goto(left.workout);
  await expect(page.getByText('This no longer exists.').or(page.getByText('This page does not exist'))).toBeVisible();
  for (const path of [left.program, left.workout.replace('/history', '/workouts')]) {
    expect(await get(page, `/api${path}`)).toEqual({ status: 404, body: { error: 'not_found' } });
  }
  expect((await get(page, '/api/admin/people')).status).toBe(404);
});
