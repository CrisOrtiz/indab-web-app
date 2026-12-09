import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { CLOUD_FUNCTIONS } from '../../core/firebase/firebase.providers';
import { Admin } from './admin';

describe('Admin home', () => {
  let fixture: ComponentFixture<Admin>;
  let el: HTMLElement;
  const isAdmin = signal(true);
  const isSuperAdmin = signal(false);

  beforeEach(async () => {
    isAdmin.set(true);
    isSuperAdmin.set(false);
    TestBed.configureTestingModule({
      imports: [Admin],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { isAdmin, isSuperAdmin } },
        { provide: CLOUD_FUNCTIONS, useValue: { call: vi.fn() } },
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
    expect(el.querySelector('app-server-check')).not.toBeNull();
  });

  it('adds the order log for the superadmin only', async () => {
    expect(links()).not.toContain('/admin/trade-log');
    isSuperAdmin.set(true);
    await fixture.whenStable();
    expect(links().at(-1)).toBe('/admin/trade-log');
    expect(titles().at(-1)).toBe('Registro de órdenes');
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
    expect(el.querySelector('app-server-check')).toBeNull();
  });
});
