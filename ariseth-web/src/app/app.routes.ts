import { Routes } from '@angular/router';
import { LoginViewComponent } from './features/auth/page/login-view/login-view.component'
import { loginGuard } from './core/auth/login.guard';
import { authGuard } from './core/auth/auth.guard';
import { AppShellComponent } from './shared/app-shell/app-shell.component';
import { HomeComponent } from './features/home/home.component';
import { OkabberComponent } from './features/okabber/okabber.component';
import { TasksComponent } from './features/tasks/tasks.component';
import { HabitsComponent } from './features/habits/habits.component';
import { SettingsComponent } from './features/settings/settings.component';
import { ComingSoonComponent } from './features/coming-soon/coming-soon.component';
import { NotesComponent, notesCanDeactivate } from './features/notes/notes.component';
import { FinanceComponent } from './features/finance/finance.component';
import { JournalComponent } from './features/journal/journal.component';
import { MODULE_FALLBACK_ROUTE, MODULE_HOST_ROUTE } from './core/modules/module-routes.service';

export const routes: Routes = [
  {
    path: 'login',
    component: LoginViewComponent,
    canActivate: [loginGuard]
  },
  {
    path: '',
    component: AppShellComponent,
    canActivate: [authGuard],
    // Module routes (`m/<id>`) are added in front of these children at runtime by ModuleRoutesService.
    data: { [MODULE_HOST_ROUTE]: true },
    children: [
      { path: 'home', component: HomeComponent, title: 'Home · Ariseth' },
      { path: 'planner', component: OkabberComponent, title: 'Planner · Ariseth' },
      { path: 'tasks', component: TasksComponent, title: 'Tasks · Ariseth' },
      { path: 'habits', component: HabitsComponent, title: 'Habits · Ariseth' },
      { path: 'settings', component: SettingsComponent, title: 'Settings · Ariseth' },
      { path: 'finance', component: FinanceComponent, title: 'Finance · Ariseth' },
      { path: 'notes', component: NotesComponent, canDeactivate: [notesCanDeactivate], title: 'Notes · Ariseth' },
      { path: 'goals', component: ComingSoonComponent, data: { titleKey: 'nav.goals' }, title: 'Goals · Ariseth' },
      { path: 'journal', component: JournalComponent, title: 'Journal · Ariseth' },
      { path: 'support', component: ComingSoonComponent, data: { titleKey: 'nav.support' }, title: 'Support · Ariseth' },
      MODULE_FALLBACK_ROUTE,
      { path: 'dashboard', redirectTo: 'home', pathMatch: 'full' },
      { path: 'okabber', redirectTo: 'planner', pathMatch: 'full' },
      { path: '', redirectTo: 'home', pathMatch: 'full' }
    ]
  },
  {
    path: '**',
    redirectTo: 'home'
  }
];
