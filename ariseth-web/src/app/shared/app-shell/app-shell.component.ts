import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AppearancePrefsService } from '../../features/settings/appearance-prefs.service';
import { ModuleRegistryService } from '../../core/modules/module-registry.service';
import { ModuleRoutesService } from '../../core/modules/module-routes.service';
import { QuickDialComponent } from '../quick-dial/quick-dial.component';
import { SidebarComponent } from '../sidebar/sidebar.component';
import { ToastsComponent } from '../toast/toasts.component';
import { CurrentUserService } from '../user/current-user.service';

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, SidebarComponent, QuickDialComponent, ToastsComponent],
  templateUrl: './app-shell.component.html',
  styleUrl: './app-shell.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AppShellComponent implements OnInit {
  private readonly currentUser = inject(CurrentUserService);
  private readonly appearancePrefs = inject(AppearancePrefsService);
  private readonly moduleRoutes = inject(ModuleRoutesService);
  private readonly modules = inject(ModuleRegistryService);

  ngOnInit(): void {
    this.currentUser.refresh();
    // The shell exists only after login, so this (re)loads the user's modules on every login.
    this.moduleRoutes.start();
    this.modules.refresh();
  }
}
