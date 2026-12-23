import { hashPassword, verifyPassword } from '../src/auth/passwords';

describe('passwords', () => {
  it('verifies its own hash and hashes the same password differently each time', async () => {
    const first = await hashPassword('correct horse battery');
    const second = await hashPassword('correct horse battery');
    expect(first).not.toBe(second);
    expect(await verifyPassword('correct horse battery', first)).toBe(true);
    expect(await verifyPassword('correct horse battery', second)).toBe(true);
    expect(await verifyPassword('correct horse batterY', first)).toBe(false);
  });

  it('stores an argon2id PHC string with the agreed parameters and a 16-byte salt', async () => {
    const phc = await hashPassword('correct horse battery');
    const match = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(phc);
    expect(match).not.toBeNull();
    expect(Buffer.from(match![1], 'base64')).toHaveLength(16);
    expect(Buffer.from(match![2], 'base64')).toHaveLength(32);
  });

  it('reads a PHC string made by the argon2 reference implementation', async () => {
    const reference = '$argon2id$v=19$m=65536,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc';
    expect(await verifyPassword('password', reference)).toBe(true);
    expect(await verifyPassword('passwore', reference)).toBe(false);
  });

  it('answers false for a string that is not a hash', async () => {
    expect(await verifyPassword('password', 'password')).toBe(false);
    expect(await verifyPassword('password', '')).toBe(false);
  });

  it('treats the composed and the decomposed form of a password as the same', async () => {
    const composed = 'parol\u0103 \u0219i \u00een\u0103'.normalize('NFC');
    const decomposed = composed.normalize('NFD');
    expect(decomposed).not.toBe(composed);
    expect(await verifyPassword(decomposed, await hashPassword(composed))).toBe(true);
    expect(await verifyPassword(composed, await hashPassword(decomposed))).toBe(true);
  });
});
