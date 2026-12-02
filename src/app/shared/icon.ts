import { Component, Input, inject } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ICONS } from './icons';

/**
 * Icono SVG local (Ionicons v7, MIT).
 * Se usa como <app-icon name="people-outline" /> y hereda el color del texto.
 */
@Component({
  selector: 'app-icon',
  standalone: true,
  template: `<span class="gs-icon" [innerHTML]="svg"></span>`,
})
export class Icon {
  @Input() name = '';

  private sanitizer = inject(DomSanitizer);

  get svg(): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(ICONS[this.name] || '');
  }
}
