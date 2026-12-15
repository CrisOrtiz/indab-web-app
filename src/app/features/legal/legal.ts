import { Component, inject } from '@angular/core';
import { I18n } from '../../core/i18n/i18n.service';
import { LegalDocs } from './legal-docs';

/** `/legal`: the risk notice, terms of use and privacy note, public and linked from the footer. */
@Component({
  selector: 'app-legal',
  imports: [LegalDocs],
  template: `
    @let t = i18n.messages().legal;
    <section class="container">
      <h1>{{ t.title }}</h1>
      <p class="intro">{{ t.intro }}</p>
      <app-legal-docs />
    </section>
  `,
  styles: `
    :host {
      display: block;
      padding: 48px 0;
    }

    h1 {
      margin-top: 0;
    }

    .intro {
      color: var(--color-muted);
    }

    app-legal-docs {
      max-width: 720px;
    }
  `,
})
export class Legal {
  protected readonly i18n = inject(I18n);
}
