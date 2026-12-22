import { Component, computed, inject, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { I18n } from '../../core/i18n/i18n.service';
import { LEGAL_TEXTS } from './legal-texts';

/**
 * The three legal texts in the chosen language: in full on `/legal`, or folded (one `<details>`
 * per text, the risk notice open) on the acceptance step of `/account-setup`.
 */
@Component({
  selector: 'app-legal-docs',
  template: `
    @let t = texts();
    @for (doc of t.docs; track doc.id; let first = $first) {
      @if (folded()) {
        <details [id]="doc.id" [open]="first">
          <summary>{{ doc.title }}</summary>
          <ng-container *ngTemplateOutlet="body; context: { $implicit: doc }" />
        </details>
      } @else {
        <article [id]="doc.id">
          <h2>{{ doc.title }}</h2>
          <ng-container *ngTemplateOutlet="body; context: { $implicit: doc }" />
        </article>
      }
    }
    <p class="updated">{{ t.updated }}</p>

    <ng-template #body let-doc>
      <p class="intro">{{ doc.intro }}</p>
      @for (section of doc.sections; track section.heading) {
        <h3>{{ section.heading }}</h3>
        @if (section.text) {
          <p>{{ section.text }}</p>
        }
        @if (section.points) {
          <ul>
            @for (point of section.points; track point) {
              <li>{{ point }}</li>
            }
          </ul>
        }
      }
    </ng-template>
  `,
  imports: [NgTemplateOutlet],
  styleUrl: './legal-docs.scss',
})
export class LegalDocs {
  private readonly i18n = inject(I18n);

  /** Each text folded in a `<details>`, for the acceptance step. */
  readonly folded = input(false);

  protected readonly texts = computed(() => LEGAL_TEXTS[this.i18n.language()]);
}
