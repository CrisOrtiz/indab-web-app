import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { App } from './app';
import { AuthService } from './core/auth/auth.service';
import { quietFeatureFlags } from './core/features/testing';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([]),
        // The "Volver al gráfico" shortcut reads the feature flags for other accounts' trades.
        ...quietFeatureFlags().providers,
        {
          provide: AuthService,
          useValue: {
            isLoggedIn: signal(false),
            hasAcademyAccess: signal(false),
            isAdmin: signal(false),
            isStaff: signal(false),
            // The seasonal theme reads the birth date for the birthday.
            profile: signal(null),
          },
        },
      ],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should show the login link to signed-out visitors', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('a[href="/login"]')?.textContent).toContain('Ingresar');
  });

  it('shows the copyright footer on every page', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const footer = (fixture.nativeElement as HTMLElement).querySelector('app-footer');
    expect(footer?.textContent).toContain('INDAB & crisortizdev');
    expect(footer?.querySelector('a[href="https://crisortiz.github.io"]')).not.toBeNull();
  });
});
