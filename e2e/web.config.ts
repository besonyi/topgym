import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { API_PORT, web } from './own-servers.ts';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The policy of the real server, so that these tests find what breaks under it. */
const policy = /Content-Security-Policy "(.+)"/.exec(readFileSync(here('../deploy/home/web.Caddyfile'), 'utf8'))?.[1];
if (!policy) throw new Error('No Content-Security-Policy in web.Caddyfile');

/** For `vite preview`. */
export default {
  root: here('../apps/web'),
  build: { outDir: here('dist') },
  preview: {
    ...web,
    proxy: { '/api': `http://127.0.0.1:${API_PORT}` },
    headers: { 'Content-Security-Policy': policy },
  },
};
