import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { I18n } from '../../../core/i18n/i18n.service';
import { GoogleButton } from '../../../shared/google-button/google-button';
import {
  MIN_BIRTH_DATE,
  detailsForm,
  detailsValue,
  today,
} from '../../../shared/personal-details/personal-details';
import { ErrorReporter } from '../../../core/errors/error-reporter';
import { authErrorMessage, isUnexpectedAuthError } from '../auth-errors';
import { newPasswordValidators } from '../password-rules';

@Component({
  selector: 'app-register',
  imports: [GoogleButton, ReactiveFormsModule, RouterLink],
  templateUrl: './register.html',
  styleUrl: '../auth-form.scss',
})
export class Register {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly errors = inject(ErrorReporter);
  protected readonly i18n = inject(I18n);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    displayName: ['', [Validators.required, Validators.maxLength(80)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', newPasswordValidators],
    details: detailsForm(),
  });
  protected readonly details = this.form.controls.details;
  protected readonly minBirthDate = MIN_BIRTH_DATE;
  protected readonly maxBirthDate = today();
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Shown under the Google button, which sits above the form. */
  protected readonly googleError = signal<string | null>(null);

  /**
   * Google accounts come verified; the guards then ask for the birth date on /account-setup
   * before the academy opens.
   */
  protected async signUpWithGoogle(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    this.googleError.set(null);
    try {
      await this.auth.signInWithGoogle();
      await this.router.navigateByUrl('/academy');
    } catch (e) {
      this.reportUnexpected('register-google', e);
      this.googleError.set(authErrorMessage(e, this.i18n.messages().auth.errors));
    } finally {
      this.loading.set(false);
    }
  }

  protected async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { displayName, email, password } = this.form.getRawValue();
    this.loading.set(true);
    this.error.set(null);
    try {
      await this.auth.registerWithEmail(
        displayName.trim(),
        email,
        password,
        detailsValue(this.details),
      );
      // The guards hold the academy until the email is confirmed.
      await this.router.navigateByUrl('/account-setup');
    } catch (e) {
      this.reportUnexpected('register', e);
      this.error.set(authErrorMessage(e, this.i18n.messages().auth.errors));
    } finally {
      this.loading.set(false);
    }
  }

  /** An error the form has no message for goes to the superadmin's error log. */
  private reportUnexpected(method: string, error: unknown): void {
    if (isUnexpectedAuthError(error)) {
      this.errors.reportSignIn(method, error);
    }
  }
}
