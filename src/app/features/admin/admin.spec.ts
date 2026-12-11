import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { quietFeatureFlags } from '../../core/features/testing';
import { Admin } from './admin';

describe('Admin home', () => {
  let fixture: ComponentFixture<Admin>;
  let el: HTMLElement;
  const isAdmin = signal(true);
  const isSuperAdmin = signal(false);
  let flags: ReturnType<typeof quietFeatureFlags>;

  beforeEach(async () => {
    isAdmin.set(true);
    isSuperAdmin.set(false);
    flags = quietFeatureFlags({}, 'trainer');
    TestBed.configureTestingModule({
      imports: [Admin],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { isAdmin, isSuperAdmin } },
        ...flags.providers,
      ],
    });
    fixture = TestBed.createComponent(Admin);
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  const titles = () => [...el.querySelectorAll('.card h2')].map((h) => h.textContent?.trim());
  const links = () => [...el.querySelectorAll('a.card')].map((a) => a.getAttribute('href'));

  it('opens each admin tool, users included, on its own page', () => {
    expect(titles()).toEqual([
      'Panel del mentor',
      'Usuarios',
      'Mentorías',
      'Material de estudio',
      'Formularios de evaluación',
      'Evaluaciones de práctica',
      'Revisar prácticas de trading',
      'Noticias económicas',
      'Monitor de fondeos',
      'Reseñas',
    ]);
    expect(links()).toEqual([
      '/admin/mentor',
      '/admin/users',
      '/admin/mentorships',
      '/admin/material',
      '/admin/forms',
      '/admin/evaluations',
      '/admin/practice',
      '/admin/news',
      '/academy/funding?tab=students',
      '/admin/reviews',
    ]);
    expect(el.querySelector('table')).toBeNull();
    // The server check moved to the superadmin's panel (Cris, 2026-12-11).
    expect(el.querySelector('app-server-check')).toBeNull();
  });

  it('adds the superadmin panel for the superadmin only', async () => {
    expect(links()).not.toContain('/superadmin');
    isSuperAdmin.set(true);
    await fixture.whenStable();
    expect(links().at(-1)).toBe('/superadmin');
    expect(titles().at(-1)).toBe('Panel de superadmin');
    expect(links()).not.toContain('/admin/trade-log');
  });

  it('leaves out the funded accounts for trainers while only admins see them', async () => {
    isAdmin.set(false);
    flags.flags.set({ funding: 'admins' });
    await fixture.whenStable();
    expect(links()).not.toContain('/academy/funding?tab=students');
  });

  it('shows trainers their students page, not the roles or reviews', async () => {
    isAdmin.set(false);
    await fixture.whenStable();
    expect(el.textContent).toContain('Como entrenador puedes crear evaluaciones');
    expect(titles()[1]).toBe('Estudiantes');
    expect(links()).toEqual([
      '/admin/mentor',
      '/admin/users',
      '/admin/mentorships',
      '/admin/material',
      '/admin/forms',
      '/admin/evaluations',
      '/admin/practice',
      '/admin/news',
      '/academy/funding?tab=students',
    ]);
    expect(el.textContent).not.toContain('Rol, acceso a la academia y mentorías');
  });
});
