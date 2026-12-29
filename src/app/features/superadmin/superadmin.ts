import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n } from '../../core/i18n/i18n.service';
import { Reveal } from '../../shared/reveal/reveal';
import { environment } from '../../../environments/environment';
import { ServerCheck } from './server-check/server-check';
import { StreamCheck } from './stream-check/stream-check';

type SuperadminCard = 'features' | 'errors' | 'tradeLog';

/** Google Cloud's log explorer for the project, showing the server's errors first. */
export function cloudLogsUrl(projectId: string): string {
  const query = encodeURIComponent('severity>=ERROR');
  return `https://console.cloud.google.com/logs/query;query=${query}?project=${encodeURIComponent(projectId)}`;
}

/**
 * `/superadmin` (Cris, 2026-12-11): the superadmin's technical tools, kept out of the admins'
 * page. The server check, the feature flags, the app error log, the order log, and a link to the
 * full server logs in Google Cloud (Cris signs in there with the project's Google account; the
 * app holds no Cloud credentials).
 */
@Component({
  selector: 'app-superadmin',
  imports: [Reveal, RouterLink, ServerCheck, StreamCheck],
  templateUrl: './superadmin.html',
  styleUrl: './superadmin.scss',
})
export class Superadmin {
  protected readonly i18n = inject(I18n);

  protected readonly cards: { key: SuperadminCard; link: string }[] = [
    { key: 'features', link: '/superadmin/features' },
    { key: 'errors', link: '/superadmin/errors' },
    { key: 'tradeLog', link: '/superadmin/trade-log' },
  ];

  protected readonly cloudLogs = cloudLogsUrl(environment.firebase.projectId ?? 'indab-academy');
}
