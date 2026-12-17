import { randomInt } from 'node:crypto';

// No look-alike characters (0/O, 1/l/I) so a password read aloud or retyped from a screen works.
const LETTERS = 'abcdefghjkmnpqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';

/**
 * Temporary password the Super admin hands to an employee / student, e.g. "Kmrt-4829-wx".
 * Login uses only the bcrypt hash; the issued password is additionally kept
 * encrypted for the Super admin (lib/password-vault.ts, `users.passwords`).
 */
export function generatePassword(): string {
  const pick = (set: string, n: number) => Array.from({ length: n }, () => set[randomInt(set.length)]).join('');
  return `${pick(UPPER, 1)}${pick(LETTERS, 3)}-${pick(DIGITS, 4)}-${pick(LETTERS, 2)}`;
}
