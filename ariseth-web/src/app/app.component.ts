import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AccentService } from './core/theme/accent.service';
import { ThemeService } from './core/theme/theme.service';
import { I18nService } from './core/i18n/i18n.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent {
  title = 'ariseth-web';

  // Instantiated eagerly so theme + accent CSS vars are applied on boot.
  private readonly theme = inject(ThemeService);
  private readonly accent = inject(AccentService);
  private readonly i18n = inject(I18nService);
}
