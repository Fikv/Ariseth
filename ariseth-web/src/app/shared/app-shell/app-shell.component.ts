import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AppearancePrefsService } from '../../features/settings/appearance-prefs.service';
import { QuickDialComponent } from '../quick-dial/quick-dial.component';
import { SidebarComponent } from '../sidebar/sidebar.component';
import { CurrentUserService } from '../user/current-user.service';

/**
 * v3 layout: narrow pill rail (84px; top bar < 720px)
 * + main panel (radius 24, scrolls) hosting the routed page.
 * Pages render <app-page-header> first, then their content inside `.page-body`.
 * Also hosts the Quick Dial overlay (Alt+Space / QuickDialService.open()).
 */
@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, SidebarComponent, QuickDialComponent],
  templateUrl: './app-shell.component.html',
  styleUrl: './app-shell.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AppShellComponent implements OnInit {
  private readonly currentUser = inject(CurrentUserService);
  /** Instantiated here so saved density / font size apply on every page. */
  private readonly appearancePrefs = inject(AppearancePrefsService);

  ngOnInit(): void {
    this.currentUser.refresh();
  }
}
