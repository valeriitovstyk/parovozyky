import { describe, expect, it } from 'vitest';
import { isBirthday } from '../src/birthday';

const none = new URLSearchParams('');

describe('birthday greeting date', () => {
  it('is shown on 17 December of any year, the whole local day', () => {
    expect(isBirthday(new Date(2026, 11, 17, 0, 0, 0), none)).toBe(true);
    expect(isBirthday(new Date(2026, 11, 17, 23, 59, 59), none)).toBe(true);
    expect(isBirthday(new Date(2031, 11, 17, 12, 0, 0), none)).toBe(true);
  });
  it('is not shown on other days', () => {
    expect(isBirthday(new Date(2026, 11, 16, 23, 59, 59), none)).toBe(false);
    expect(isBirthday(new Date(2026, 11, 18, 0, 0, 0), none)).toBe(false);
    expect(isBirthday(new Date(2026, 10, 17), none)).toBe(false);
    expect(isBirthday(new Date(2027, 0, 17), none)).toBe(false);
  });
  it('is off in test mode and can be forced by the URL', () => {
    expect(isBirthday(new Date(2026, 11, 17), none, true)).toBe(false);
    expect(isBirthday(new Date(2026, 5, 1), new URLSearchParams('birthday=1'), true)).toBe(true);
    expect(isBirthday(new Date(2026, 11, 17), new URLSearchParams('birthday=0'))).toBe(false);
  });
});
