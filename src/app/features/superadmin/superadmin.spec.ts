import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CLOUD_FUNCTIONS } from '../../core/firebase/firebase.providers';
import { CopierService } from '../copier/copier.service';
import { Superadmin, cloudLogsUrl } from './superadmin';

describe('Superadmin', () => {
  it('lists the superadmin tools, the server check and the Cloud logs link', async () => {
    TestBed.configureTestingModule({
      imports: [Superadmin],
      providers: [
        provideRouter([]),
        { provide: CLOUD_FUNCTIONS, useValue: { call: vi.fn() } },
        {
          provide: CopierService,
          useValue: { watchSettings: () => () => undefined, watchStatus: () => () => undefined },
        },
      ],
    });
    const fixture = TestBed.createComponent(Superadmin);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toBe('Panel de superadmin');
    const links = [...el.querySelectorAll('a.card')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/superadmin/features', '/superadmin/errors', '/superadmin/trade-log']);
    expect(el.querySelector('app-server-check')).not.toBeNull();
    expect(el.querySelector('app-stream-check')).not.toBeNull();
    const cloud = el.querySelector('.logs a') as HTMLAnchorElement;
    expect(cloud.target).toBe('_blank');
    expect(cloud.href).toContain('console.cloud.google.com/logs');
  });

  it('builds the log explorer link for the project, errors first', () => {
    expect(cloudLogsUrl('indab-academy')).toBe(
      'https://console.cloud.google.com/logs/query;query=severity%3E%3DERROR?project=indab-academy',
    );
  });
});
