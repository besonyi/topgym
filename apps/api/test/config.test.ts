import { loadConfig } from '../src/config';

const DATABASE_URL = 'postgres://topgym@db:5432/topgym';

describe('the configuration', () => {
  it('needs only the database during development', () => {
    expect(loadConfig({ DATABASE_URL })).toEqual({
      databaseUrl: DATABASE_URL,
      webOrigin: 'http://localhost:5174',
      signInDays: 180,
      trustProxy: false,
      host: '127.0.0.1',
      port: 3001,
    });
  });

  it('takes what a container sets', () => {
    const env = {
      DATABASE_URL,
      WEB_ORIGIN: 'https://machine.example.ts.net:8446',
      TRUST_PROXY: 'true',
      HOST: '0.0.0.0',
      PORT: '8080',
    };
    expect(loadConfig(env)).toMatchObject({
      webOrigin: 'https://machine.example.ts.net:8446',
      trustProxy: true,
      host: '0.0.0.0',
      port: 8080,
    });
  });

  it('listens only on this machine when the address is empty, not on every one', () => {
    expect(loadConfig({ DATABASE_URL, HOST: '' }).host).toBe('127.0.0.1');
  });

  it.each(['abc', '', ' ', '30o1', '3001.5', '-1', '0', '65536', '1e3'])('refuses the port "%s"', (PORT) => {
    expect(() => loadConfig({ DATABASE_URL, PORT })).toThrow(/PORT/);
  });

  // A browser sends the origin exactly so; anything else would refuse every change without a word.
  it.each([
    'https://machine.example.ts.net:8446/',
    'https://machine.example.ts.net:443',
    'https://Machine.example.ts.net',
    'machine.example.ts.net',
    '',
  ])('refuses "%s" as the address of the web app', (WEB_ORIGIN) => {
    expect(() => loadConfig({ DATABASE_URL, WEB_ORIGIN })).toThrow(/WEB_ORIGIN/);
  });
});
