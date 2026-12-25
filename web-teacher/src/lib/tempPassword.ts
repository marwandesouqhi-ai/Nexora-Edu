import { isStrongPassword } from './passwordRule';

// No look-alike characters (0/O, 1/l/I): the teacher reads this out or copies it once.
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

/** A one-time password for a new assistant: `length` characters from the browser's secure generator. */
export function randomTempPassword(length = 12): string {
  let out = '';
  while (out.length < length) {
    // bytes past the last whole multiple are dropped, so every character is equally likely
    for (const b of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (b < 256 - (256 % CHARS.length) && out.length < length) out += CHARS[b % CHARS.length];
    }
  }
  // a draw that misses a kind of character would be refused by the password policy: draw again
  return isStrongPassword(out) ? out : randomTempPassword(length);
}
