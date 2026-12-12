import { Validators, type ValidatorFn } from '@angular/forms';

/** Shortest password the forms accept (the Firebase Auth password policy should match it). */
export const MIN_PASSWORD_LENGTH = 8;

/** At least one letter (any alphabet) and one digit. */
export const PASSWORD_PATTERN = /^(?=.*\p{L})(?=.*\d).+$/u;

/** Validators for a new password: required, 8 characters or more, letters and numbers. */
export const newPasswordValidators: ValidatorFn[] = [
  Validators.required,
  Validators.minLength(MIN_PASSWORD_LENGTH),
  Validators.pattern(PASSWORD_PATTERN),
];
