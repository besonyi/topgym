import { argon2, randomBytes, randomInt, timingSafeEqual, type Argon2Parameters } from 'node:crypto';

const PARAMS = { memory: 19456, passes: 2, parallelism: 1 };
const SALT_BYTES = 16;
const HASH_BYTES = 32;

/** No 0, O, 1, l or I: a temporary password is read off one screen and typed into another. */
const TEMPORARY_ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TEMPORARY_LENGTH = 16;

export const temporaryPassword = () =>
  Array.from({ length: TEMPORARY_LENGTH }, () => TEMPORARY_ALPHABET[randomInt(TEMPORARY_ALPHABET.length)]).join('');

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

/** "ș" and "ă" can arrive composed or decomposed, depending on the keyboard; both are one password. */
const normalise = (plain: string) => plain.normalize('NFKC');

const argon2id = (params: Omit<Argon2Parameters, 'message'>, plain: string) =>
  new Promise<Buffer>((resolve, reject) => {
    argon2('argon2id', { ...params, message: plain }, (error, key) => (error ? reject(error) : resolve(key)));
  });

/** PHC strings use base64 without padding. */
const encode = (bytes: Buffer) => bytes.toString('base64').replace(/=+$/, '');

export async function hashPassword(plain: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await argon2id({ ...PARAMS, nonce: salt, tagLength: HASH_BYTES }, normalise(plain));
  const { memory, passes, parallelism } = PARAMS;
  return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${encode(salt)}$${encode(hash)}`;
}

/** Uses the parameters written in the string, so hashes stay readable if ours change. */
export async function verifyPassword(plain: string, phc: string): Promise<boolean> {
  const match = PHC.exec(phc);
  if (!match) return false;
  const [, memory, passes, parallelism, salt, hash] = match;
  const expected = Buffer.from(hash, 'base64');
  const actual = await argon2id(
    {
      memory: Number(memory),
      passes: Number(passes),
      parallelism: Number(parallelism),
      nonce: Buffer.from(salt, 'base64'),
      tagLength: expected.length,
    },
    normalise(plain),
  );
  return timingSafeEqual(actual, expected);
}
