import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AppearancePrefsService } from '../../features/settings/appearance-prefs.service';
import { QuickDialComponent } from '../quick-dial/quick-dial.component';
import { SidebarComponent } from '../sidebar/sidebar.component';
import { CurrentUserService } from '../user/current-user.service';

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
  private readonly appearancePrefs = inject(AppearancePrefsService);

  ngOnInit(): void {
    this.currentUser.refresh();
  }
}
