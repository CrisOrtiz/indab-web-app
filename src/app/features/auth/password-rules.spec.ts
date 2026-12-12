import { FormControl } from '@angular/forms';
import { newPasswordValidators } from './password-rules';

describe('newPasswordValidators', () => {
  const valid = (value: string) => new FormControl(value, newPasswordValidators).valid;

  it('accepts 8+ characters with a letter and a digit, in any alphabet', () => {
    expect(valid('secreto1')).toBe(true);
    expect(valid('contraseña9')).toBe(true);
    expect(valid('ABCDEFG7')).toBe(true);
  });

  it('refuses short passwords and passwords without letters or digits', () => {
    expect(valid('')).toBe(false);
    expect(valid('abc1234')).toBe(false);
    expect(valid('abcdefgh')).toBe(false);
    expect(valid('12345678')).toBe(false);
  });
});
