/** What the tests start when they are not given an app. Ports and database of their own. */
export const API_PORT = 3101;
const WEB_PORT = 5184;
/** `localhost`, because a browser takes the app's Secure cookie there without HTTPS. */
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const web = { host: 'localhost', port: WEB_PORT, strictPort: true };

/** On the server that `pnpm db:up` starts, but neither topgym_dev nor topgym_test. */
const DATABASE_SERVER = 'postgres://topgym:topgym@127.0.0.1:5433';
export const DATABASE = 'topgym_e2e';
export const DATABASE_URL = `${DATABASE_SERVER}/${DATABASE}`;
export const MAINTENANCE_URL = `${DATABASE_SERVER}/postgres`;

export const ADMIN = { username: 'e2e-admin', password: 'only for the browser tests' };
