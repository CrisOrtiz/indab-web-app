import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { Enrollment, UserProfile } from '../../../core/models/user-profile';
import { AdminUsers } from './users';
import { AdminService } from '../admin.service';
import { MentorshipService } from '../../mentorships/mentorship.service';
import { AdminUserRow } from '../admin-users';

const row = (
  uid: string,
  displayName: string,
  role: UserProfile['role'],
  academy?: boolean,
  funding?: boolean,
) =>
  ({
    profile: { uid, displayName, email: `${uid}@indab.co`, role } as UserProfile,
    enrollment:
      academy === undefined ? null : ({ academy, courses: [], funding } as unknown as Enrollment),
  }) as AdminUserRow;

describe('Admin users page', () => {
  let fixture: ComponentFixture<AdminUsers>;
  let el: HTMLElement;
  const rows = signal<AdminUserRow[]>([]);
  const isAdmin = signal(true);
  const fake = {
    users: computed(() => rows()),
    loading: signal(false),
    error: signal<string | null>(null),
    setRole: vi.fn(async () => undefined),
    setAcademyAccess: vi.fn(async () => undefined),
    setFunding: vi.fn(async () => undefined),
    setTrading: vi.fn(async () => undefined),
    setMentorships: vi.fn(async () => undefined),
  };
  const mentorships = {
    all: vi.fn(async () => [
      { id: 'm1', name: 'Grupo oro', active: true },
      { id: 'm2', name: 'Grupo índices', active: true },
      { id: 'm3', name: 'Grupo 2025', active: false },
    ]),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    isAdmin.set(true);
    fake.loading.set(false);
    fake.error.set(null);
    rows.set([
      row('boss', 'Ana Admin', 'admin'),
      row('jose', 'José Pérez', 'student', true, true),
      row('luis', 'Luis Díaz', 'student'),
      row('marta', 'Marta Ruiz', 'trainer', true),
    ]);
    rows()[1].profile.mentorshipIds = ['m1'];
    TestBed.configureTestingModule({
      imports: [AdminUsers],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { user: signal({ uid: 'boss' }), isAdmin } },
        { provide: MentorshipService, useValue: mentorships },
      ],
    });
    TestBed.overrideComponent(AdminUsers, {
      set: { providers: [{ provide: AdminService, useValue: fake }] },
    });
    fixture = TestBed.createComponent(AdminUsers);
    el = fixture.nativeElement;
    await fixture.whenStable();
  });

  const rowOf = (name: string) =>
    [...el.querySelectorAll('tbody tr')].find((tr) => tr.textContent?.includes(name))!;
  const roleSelect = (name: string) => rowOf(name).querySelector('select')!;
  const accessInput = (name: string) => rowOf(name).querySelector<HTMLInputElement>('input')!;
  const names = () => [...el.querySelectorAll('tbody .name')].map((n) => n.textContent!.trim());
  const message = () => el.querySelector('.message')?.textContent?.trim() ?? '';
  const change = async (control: HTMLSelectElement | HTMLInputElement, value: string | boolean) => {
    if (typeof value === 'boolean') {
      (control as HTMLInputElement).checked = value;
    } else {
      control.value = value;
    }
    control.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  };

  it('shows the totals and every user', () => {
    const stats = [...el.querySelectorAll('.stat strong')].map((s) => s.textContent);
    expect(stats).toEqual(['4', '2', '1', '1']);
    expect(names()).toEqual(['Ana Admin Tú', 'José Pérez', 'Luis Díaz', 'Marta Ruiz']);
    expect(el.textContent).toContain('4 de 4 usuarios');
  });

  it('has a title and a way back to the admin home', () => {
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Usuarios');
    expect(el.querySelector('a.back')?.getAttribute('href')).toBe('/admin');
  });

  it("links to a user's WhatsApp when they gave one", async () => {
    rows.update((list) =>
      list.map((r) =>
        r.profile.uid === 'jose'
          ? { ...r, profile: { ...r.profile, whatsapp: '+525512345678' } }
          : r,
      ),
    );
    await fixture.whenStable();
    const link = rowOf('José Pérez').querySelector('a')!;
    expect(link.getAttribute('href')).toBe('https://wa.me/525512345678');
    expect(link.textContent?.trim()).toBe('WhatsApp +525512345678');
    expect(rowOf('Luis Díaz').querySelector('a')).toBeNull();
  });

  it('turns access on and off with switches (the shared iOS-style `.toggle`)', async () => {
    isAdmin.set(true);
    await fixture.whenStable();
    const toggles = [...rowOf('Luis Díaz').querySelectorAll<HTMLInputElement>('input')];
    expect(toggles).toHaveLength(3);
    for (const input of toggles) {
      expect(input.type).toBe('checkbox');
      expect(input.getAttribute('role')).toBe('switch');
      expect(input.classList).toContain('toggle');
    }
  });

  it('appoints trainers', async () => {
    await change(roleSelect('Luis Díaz'), 'trainer');
    expect(fake.setRole).toHaveBeenCalledWith('luis', 'trainer');
    expect(message()).toContain('Luis Díaz ahora es entrenador.');
  });

  it('shows the loading and error states', async () => {
    fake.loading.set(true);
    await fixture.whenStable();
    expect(el.textContent).toContain('Cargando usuarios…');
    isAdmin.set(true);
    fake.loading.set(false);
    fake.error.set('No se pudo cargar la lista de usuarios.');
    await fixture.whenStable();
    expect(el.querySelector('table')).toBeNull();
    expect(el.textContent).toContain('No se pudo cargar la lista de usuarios.');
  });

  it('filters by search text, role and access', async () => {
    const search = el.querySelector<HTMLInputElement>('input[type=search]')!;
    search.value = 'jose';
    search.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(names()).toEqual(['José Pérez']);
    expect(el.textContent).toContain('1 de 4 usuarios');

    search.value = 'nadie';
    search.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(el.textContent).toContain('No hay usuarios que coincidan');

    search.value = '';
    search.dispatchEvent(new Event('input'));
    await change(el.querySelector<HTMLSelectElement>('[aria-label="Filtrar por rol"]')!, 'admin');
    expect(names()).toEqual(['Ana Admin Tú']);
    await change(el.querySelector<HTMLSelectElement>('[aria-label="Filtrar por rol"]')!, 'trainer');
    expect(names()).toEqual(['Marta Ruiz']);
    await change(el.querySelector<HTMLSelectElement>('[aria-label="Filtrar por rol"]')!, 'all');
    await change(
      el.querySelector<HTMLSelectElement>('[aria-label="Filtrar por acceso"]')!,
      'pending',
    );
    expect(names()).toEqual(['Ana Admin Tú', 'Luis Díaz']);
  });

  it('adds students to mentorships and takes them out', async () => {
    const jose = rowOf('José Pérez');
    expect(jose.querySelector('.chip')?.textContent).toContain('Grupo oro');
    // Inactive mentorships and the ones they are already in are not offered.
    const add = el.querySelector<HTMLSelectElement>(
      '[aria-label="Agregar a José Pérez a una mentoría"]',
    )!;
    expect([...add.options].map((o) => o.textContent?.trim())).toEqual([
      '+ Agregar',
      'Grupo índices',
    ]);
    await change(add, 'm2');
    expect(fake.setMentorships).toHaveBeenCalledWith('jose', ['m1', 'm2']);
    expect(message()).toContain('José Pérez ahora está en Grupo índices.');

    el.querySelector<HTMLButtonElement>('[aria-label="Quitar a José Pérez de Grupo oro"]')!.click();
    await fixture.whenStable();
    expect(fake.setMentorships).toHaveBeenLastCalledWith('jose', []);
    expect(message()).toContain('José Pérez salió de Grupo oro.');
    // Only students join mentorships.
    expect(rowOf('Marta Ruiz').querySelector('.chips')).toBeNull();
  });

  it('filters by mentorship', async () => {
    const filter = el.querySelector<HTMLSelectElement>('[aria-label="Filtrar por mentoría"]')!;
    await change(filter, 'm1');
    expect(names()).toEqual(['José Pérez']);
    await change(filter, 'none');
    expect(names()).toEqual(['Luis Díaz']);
  });

  it('does not let admins change their own role', () => {
    expect(roleSelect('Ana Admin').disabled).toBe(true);
    expect(roleSelect('Ana Admin').title).toContain('No puedes quitarte tu propio rol');
    expect(roleSelect('Luis Díaz').disabled).toBe(false);
  });

  it('asks before promoting to admin and reverts when cancelled', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await change(roleSelect('Luis Díaz'), 'admin');
    expect(window.confirm).toHaveBeenCalledWith('¿Dar permisos de administrador a Luis Díaz?');
    expect(fake.setRole).not.toHaveBeenCalled();
    expect(roleSelect('Luis Díaz').value).toBe('student');
  });

  it('promotes a user after confirmation', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await change(roleSelect('Luis Díaz'), 'admin');
    expect(fake.setRole).toHaveBeenCalledWith('luis', 'admin');
    expect(message()).toContain('Luis Díaz ahora es administrador.');
  });

  it('demotes without asking', async () => {
    rows.update((list) => [...list, row('eva', 'Eva Ruiz', 'admin')]);
    await fixture.whenStable();
    const confirm = vi.spyOn(window, 'confirm');
    await change(roleSelect('Eva Ruiz'), 'student');
    expect(confirm).not.toHaveBeenCalled();
    expect(fake.setRole).toHaveBeenCalledWith('eva', 'student');
    expect(message()).toContain('Eva Ruiz ahora es estudiante.');
  });

  it('reverts the role and shows an error when the write is denied', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fake.setRole.mockRejectedValueOnce(new Error('permission-denied'));
    await change(roleSelect('Luis Díaz'), 'admin');
    expect(roleSelect('Luis Díaz').value).toBe('student');
    expect(el.querySelector('.message.error')?.textContent).toContain(
      'No se pudo guardar el cambio para Luis Díaz.',
    );
  });

  it('grants and revokes academy access', async () => {
    await change(accessInput('Luis Díaz'), true);
    expect(fake.setAcademyAccess).toHaveBeenCalledWith('luis', true);
    expect(message()).toContain('Luis Díaz ahora tiene acceso a la academia.');

    await change(accessInput('José Pérez'), false);
    expect(fake.setAcademyAccess).toHaveBeenCalledWith('jose', false);
    expect(message()).toContain('Se quitó el acceso a la academia a José Pérez.');
  });

  it('turns the funded accounts tool on and off per user; admins always have it', async () => {
    const funding = (name: string) =>
      rowOf(name).querySelector<HTMLInputElement>(`[aria-label="Fondeos de ${name}"]`)!;
    expect(funding('José Pérez').checked).toBe(true);
    expect(funding('Luis Díaz').checked).toBe(false);
    expect(rowOf('Ana Admin').textContent).toContain('Siempre activo');
    expect(rowOf('Ana Admin').querySelector('[aria-label^="Fondeos de"]')).toBeNull();

    await change(funding('Luis Díaz'), true);
    expect(fake.setFunding).toHaveBeenCalledWith('luis', true);
    expect(message()).toContain('Luis Díaz ahora puede usar Fondeos.');

    await change(funding('José Pérez'), false);
    expect(fake.setFunding).toHaveBeenCalledWith('jose', false);
    expect(message()).toContain('Se apagó Fondeos para José Pérez.');

    fake.setFunding.mockRejectedValueOnce(new Error('permission-denied'));
    await change(funding('Marta Ruiz'), true);
    expect(funding('Marta Ruiz').checked).toBe(false);
  });

  it('turns the trading tool on and off per user; admins always have it', async () => {
    const trading = (name: string) =>
      rowOf(name).querySelector<HTMLInputElement>(`[aria-label="Operar de ${name}"]`)!;
    expect(trading('Luis Díaz').checked).toBe(false);
    expect(rowOf('Ana Admin').querySelector('[aria-label^="Operar de"]')).toBeNull();
    await change(trading('Luis Díaz'), true);
    expect(fake.setTrading).toHaveBeenCalledWith('luis', true);
    expect(message()).toContain('Luis Díaz ahora puede operar su cTrader desde INDAB.');
  });

  it('unticks the switch again when granting access fails', async () => {
    fake.setAcademyAccess.mockRejectedValueOnce(new Error('permission-denied'));
    await change(accessInput('Luis Díaz'), true);
    expect(accessInput('Luis Díaz').checked).toBe(false);
    expect(el.querySelector('.message.error')).not.toBeNull();
  });

  it('disables a row while its change is saving', async () => {
    let finish!: () => void;
    fake.setAcademyAccess.mockReturnValueOnce(
      new Promise<undefined>((r) => (finish = () => r(undefined))),
    );
    accessInput('Luis Díaz').checked = true;
    accessInput('Luis Díaz').dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(accessInput('Luis Díaz').disabled).toBe(true);
    expect(roleSelect('Luis Díaz').disabled).toBe(true);
    expect(accessInput('José Pérez').disabled).toBe(false);
    finish();
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    expect(accessInput('Luis Díaz').disabled).toBe(false);
  });

  it('notes that admins already have access and lets the message be dismissed', async () => {
    expect(rowOf('Ana Admin').textContent).toContain('Los administradores ya tienen acceso.');
    await change(accessInput('Luis Díaz'), true);
    el.querySelector<HTMLButtonElement>('.dismiss')!.click();
    await fixture.whenStable();
    expect(el.querySelector('.message')).toBeNull();
  });

  describe('for a trainer (mentor)', () => {
    beforeEach(async () => {
      isAdmin.set(false);
      fixture.detectChanges();
      await fixture.whenStable();
    });

    it('lists only students, with no roles to change', () => {
      expect(names()).toEqual(['José Pérez', 'Luis Díaz']);
      expect(el.textContent).toContain('habilita el acceso a la academia de las cuentas nuevas');
      expect(el.querySelector('[aria-label^="Rol de"]')).toBeNull();
      expect(el.querySelector('[aria-label="Filtrar por rol"]')).toBeNull();
      expect([...el.querySelectorAll('th')].map((th) => th.textContent?.trim())).not.toContain(
        'Rol',
      );
      expect([...el.querySelectorAll('.stat')].map((s) => s.textContent)).toHaveLength(2);
      expect(el.querySelector('[aria-label^="Fondeos de"]')).toBeNull();
    });

    it('grants academy access to a pending student but cannot take it away', async () => {
      await change(accessInput('Luis Díaz'), true);
      expect(fake.setAcademyAccess).toHaveBeenCalledWith('luis', true);
      expect(message()).toContain('Luis Díaz ahora tiene acceso a la academia.');

      const jose = accessInput('José Pérez');
      expect(jose.disabled).toBe(true);
      expect(jose.title).toBe('Solo un administrador puede quitar el acceso.');
    });

    it('adds students to mentorships', async () => {
      const add = el.querySelector<HTMLSelectElement>(
        '[aria-label="Agregar a José Pérez a una mentoría"]',
      )!;
      await change(add, 'm2');
      expect(fake.setMentorships).toHaveBeenCalledWith('jose', ['m1', 'm2']);
    });
  });
});
