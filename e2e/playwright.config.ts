import { defineConfig, devices } from '@playwright/test';
import { API_PORT, DATABASE_URL, WEB_URL } from './own-servers';

/** An app that runs already; `admin.ts` says who signs in there. Otherwise the tests start their own. */
const given = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: '.',
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    ...devices['Pixel 7'],
    viewport: { width: 390, height: 844 },
    locale: 'en-GB',
    baseURL: given ?? WEB_URL,
    // For a rehearsal behind HTTPS with a certificate of its own.
    ignoreHTTPSErrors: process.env.E2E_IGNORE_HTTPS_ERRORS === 'true',
    trace: 'retain-on-failure',
  },
  webServer: given
    ? undefined
    : [
        {
          name: 'api',
          command: 'tsx start-api.ts',
          url: `http://127.0.0.1:${API_PORT}/api/health`,
          env: {
            DATABASE_URL,
            WEB_ORIGIN: WEB_URL,
            PORT: String(API_PORT),
            HOST: '127.0.0.1',
            TRUST_PROXY: 'false',
          },
        },
        {
          name: 'web',
          // The app as it is built for the server.
          command:
            'pnpm --filter @topgym/web exec vite build --outDir ../../e2e/dist --emptyOutDir --logLevel warn && ' +
            'pnpm --filter @topgym/web exec vite preview --config ../../e2e/web.config.ts',
          url: WEB_URL,
        },
      ],
});
