import { TestBed } from '@angular/core/testing';
import { PdfPreview } from './pdf-preview';

describe('PdfPreview', () => {
  const render = () => {
    TestBed.configureTestingModule({ imports: [PdfPreview] });
    const fixture = TestBed.createComponent(PdfPreview);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, host: fixture.componentInstance };
  };

  it('opens, says when a file cannot be shown and still offers the download', async () => {
    const { fixture, el, host } = render();
    let downloads = 0;
    host.download.subscribe(() => downloads++);
    await host.open(new TextEncoder().encode('not a pdf'));
    fixture.detectChanges();
    expect(el.querySelector('dialog')!.hasAttribute('open')).toBe(true);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('descargar el PDF igual');
    const buttons = [...el.querySelectorAll<HTMLButtonElement>('footer button')];
    buttons.find((b) => b.textContent?.includes('Descargar PDF'))!.click();
    expect(downloads).toBe(1);
    buttons.find((b) => b.textContent?.includes('Volver'))!.click();
    expect(el.querySelector('dialog')!.hasAttribute('open')).toBe(false);
  });
});
