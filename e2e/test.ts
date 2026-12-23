import { expect, test as base, type Page } from '@playwright/test';
import { admin } from './admin';

export { expect };

/** As `@playwright/test`, but a test fails, too, when its page breaks the policy or throws. */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ context }, use) => {
      const problems: string[] = [];
      await context.exposeBinding('reportViolation', (_source, text: string) => void problems.push(text));
      await context.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) => {
          const { effectiveDirective, blockedURI, sourceFile } = event;
          (window as unknown as { reportViolation: (text: string) => void }).reportViolation(
            `Against the security policy: ${effectiveDirective}, ${blockedURI}, ${sourceFile}`,
          );
        });
      });
      context.on('weberror', (error) => void problems.push(String(error.error())));
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

/** Nobody is signed in on the page, and it shows so. */
export async function signIn(page: Page, { username, password }: { username: string; password: string }) {
  await page.goto('/');
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export async function signOut(page: Page) {
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
}

/** Makes an account as the admin does, and returns it with its temporary password. */
export async function addPerson(page: Page): Promise<{ username: string; password: string }> {
  const username = `e2e-${crypto.randomUUID().slice(0, 13)}`;
  await signIn(page, admin);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: 'People' }).click();
  await page.getByRole('button', { name: 'Add a person' }).click();
  const add = page.getByRole('dialog', { name: 'Add a person' });
  await add.getByLabel('Username').fill(username);
  await add.getByRole('button', { name: 'Create account' }).click();
  const made = page.getByRole('dialog', { name: `Temporary password for ${username}` });
  const password = (await made.getByText(/^[a-zA-Z2-9]{16}$/).textContent())!;
  await made.getByRole('button', { name: 'I have saved it' }).click();
  await expect(page.getByRole('button', { name: `${username} Has not chosen a password yet` })).toBeVisible();
  await signOut(page);
  return { username, password };
}

/** The first sign-in with the temporary password, which has to be replaced. */
export async function signInFirst(page: Page, person: { username: string; password: string }) {
  await signIn(page, person);
  await expect(page.getByRole('heading', { name: 'Choose your password' })).toBeVisible();
  await page.getByLabel('Temporary password').fill(person.password);
  await page.getByLabel('New password').fill(`${person.password} but longer`);
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('heading', { name: 'No program yet' })).toBeVisible();
}
