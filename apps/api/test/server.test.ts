import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { connect, createServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { testDatabaseUrl } from './database-url';
import { testConfig } from './helpers';

const script = fileURLToPath(new URL('../src/server.ts', import.meta.url));

let server: ChildProcess | undefined;
afterEach(() => void server?.kill('SIGKILL'));

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  return port;
}

/** The real server in a process of its own. Without a shell or wrapper, so that signals reach it. */
function start(port: string): ChildProcess {
  server = spawn(process.execPath, ['--import', 'tsx', script], {
    env: { ...process.env, DATABASE_URL: testDatabaseUrl, PORT: port },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  return server;
}

const isListening = (port: number) =>
  fetch(`http://127.0.0.1:${port}/api/health`).then(({ ok }) => ok, () => false);

describe('the server', () => {
  it('finishes the requests in progress when it is told to stop', async () => {
    const port = await freePort();
    const child = start(String(port));
    const exited = once(child, 'exit');
    await expect.poll(() => isListening(port), { timeout: 15_000 }).toBe(true);

    // Half a request, on a connection that is kept open as the proxy keeps it.
    const body = JSON.stringify({ username: 'nobody', password: 'wrong' });
    const socket = connect(port, '127.0.0.1');
    let answer = '';
    socket.on('data', (part) => (answer += part));
    socket.write(
      'POST /api/auth/sign-in HTTP/1.1\r\nHost: x\r\nConnection: keep-alive\r\n' +
        `Origin: ${testConfig.webOrigin}\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n` +
        body.slice(0, 10),
    );
    // Long enough for the server to have read it.
    await new Promise((resolve) => setTimeout(resolve, 200));

    child.kill('SIGTERM');
    await expect.poll(() => isListening(port), { timeout: 5_000 }).toBe(false);
    socket.write(body.slice(10));

    await expect.poll(() => answer, { timeout: 5_000 }).toContain('wrong_credentials');
    expect(answer).toMatch(/^HTTP\/1\.1 401 /);
    expect(await exited).toEqual([0, null]);
  }, 30_000);

  it('does not start with a port that is not a number', async () => {
    const child = start('30o1');
    let output = '';
    child.stderr!.on('data', (part) => (output += part));
    const [code] = await once(child, 'exit');
    expect(code).toBe(1);
    expect(output).toContain('PORT');
  }, 30_000);
});
