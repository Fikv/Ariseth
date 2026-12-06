import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  computed,
  inject,
  signal
} from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import {
  LucideActivity,
  LucideBook,
  LucideCalendar,
  LucideCalendarRange,
  LucideChevronDown,
  LucideCircleDollarSign,
  LucideCircleQuestionMark,
  LucideDynamicIcon,
  LucideFile,
  type LucideIconInput,
  LucideLayoutGrid,
  LucideLogOut,
  LucideMoon,
  LucidePaintbrush,
  LucideSettings,
  LucideSquareCheck,
  LucideSun,
  LucideTarget
} from '@lucide/angular';
import { filter } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../../core/auth/auth.service';
import { I18nService, LANGS, type Lang } from '../../core/i18n/i18n.service';
import { TPipe } from '../../core/i18n/t.pipe';
import { ThemeService } from '../../core/theme/theme.service';
import { ShellStateService } from '../app-shell/shell-state.service';
import { CurrentUserService } from '../user/current-user.service';

interface NavLink {
  kind: 'link';
  key: string;
  icon: LucideIconInput;
  link: string;
  fragment?: string;
  badge?: 'tasks';
  trackActive?: boolean;
}

interface NavGroup {
  kind: 'group';
  id: 'planner' | 'settings';
  key: string;
  icon: LucideIconInput;
  children: NavLink[];
}

type NavEntry = NavLink | NavGroup;

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [
    RouterLink,
    RouterLinkActive,
    LucideDynamicIcon,
    LucideChevronDown,
    LucideLogOut,
    LucideSettings,
    LucideSun,
    LucideMoon,
    TPipe
  ],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SidebarComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly currentUser = inject(CurrentUserService);
  readonly theme = inject(ThemeService);
  readonly shell = inject(ShellStateService);
  readonly i18n = inject(I18nService);
  readonly langs = LANGS;

  readonly menuOpen = signal(false);
  readonly tip = signal<string | null>(null);
  readonly tipTop = signal(0);
  private readonly expanded = signal<Record<'planner' | 'settings', boolean>>({
    planner: false,
    settings: false
  });

  readonly entries: NavEntry[] = [
    { kind: 'link', key: 'nav.home', icon: LucideLayoutGrid, link: '/home' },
    {
      kind: 'group',
      id: 'planner',
      key: 'nav.planner',
      icon: LucideCalendar,
      children: [
        { kind: 'link', key: 'nav.calendar', icon: LucideCalendarRange, link: '/planner' },
        { kind: 'link', key: 'nav.tasks', icon: LucideSquareCheck, link: '/tasks', badge: 'tasks' },
        { kind: 'link', key: 'nav.notes', icon: LucideFile, link: '/notes' },
        { kind: 'link', key: 'nav.goals', icon: LucideTarget, link: '/goals' },
        { kind: 'link', key: 'nav.habits', icon: LucideActivity, link: '/habits' },
        { kind: 'link', key: 'nav.journal', icon: LucideBook, link: '/journal' }
      ]
    },
    { kind: 'link', key: 'nav.finance', icon: LucideCircleDollarSign, link: '/finance' },
    {
      kind: 'group',
      id: 'settings',
      key: 'nav.settings',
      icon: LucideSettings,
      children: [
        {
          kind: 'link',
          key: 'nav.appearance',
          icon: LucidePaintbrush,
          link: '/settings',
          fragment: 'appearance',
          trackActive: false
        },
        { kind: 'link', key: 'nav.support', icon: LucideCircleQuestionMark, link: '/support' }
      ]
    }
  ];

  readonly url = signal(this.router.url);

  constructor() {
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed()
      )
      .subscribe(e => {
        this.url.set(e.urlAfterRedirects);
        this.syncExpandedFromRoute();
      });
    this.syncExpandedFromRoute();
  }

  readonly plannerPending = computed(() => {
    const n = this.shell.taskBadge();
    return n !== null && n > 0 && !this.isExpanded('planner');
  });

  isExpanded(id: 'planner' | 'settings'): boolean {
    return this.expanded()[id];
  }

  toggleGroup(id: 'planner' | 'settings'): void {
    this.expanded.update(s => ({ ...s, [id]: !s[id] }));
  }

  isGroupActive(group: NavGroup): boolean {
    const path = this.url().split('?')[0].split('#')[0];
    return group.children.some(c => path === c.link || path.startsWith(c.link + '/'));
  }

  isLinkActive(link: NavLink): boolean {
    if (link.trackActive === false) return false;
    const path = this.url().split('?')[0].split('#')[0];
    return path === link.link || path.startsWith(link.link + '/');
  }

  setLang(lang: Lang): void {
    this.i18n.setLang(lang);
  }

  showTip(key: string, event?: Event): void {
    this.tip.set(key);
    const target = event?.currentTarget as HTMLElement | undefined;
    const rail = this.host.nativeElement.querySelector('.rail') as HTMLElement | null;
    if (target && rail) {
      const rr = rail.getBoundingClientRect();
      const br = target.getBoundingClientRect();
      this.tipTop.set(br.top + br.height / 2 - rr.top);
    }
  }

  hideTip(): void {
    this.tip.set(null);
  }

  tipLabel(): string {
    const key = this.tip();
    return key ? this.i18n.t(key) : '';
  }

  toggleMenu(): void {
    this.menuOpen.update(open => !open);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (this.menuOpen() && !this.host.nativeElement.querySelector('.rail__avatar')?.contains(event.target as Node)) {
      this.menuOpen.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.menuOpen.set(false);
    this.tip.set(null);
  }

  logout(): void {
    this.menuOpen.set(false);
    this.auth.logout();
    this.currentUser.refresh();
    this.router.navigate(['/login']);
  }

  private syncExpandedFromRoute(): void {
    const path = this.url().split('?')[0].split('#')[0];
    const next = { ...this.expanded() };
    for (const entry of this.entries) {
      if (entry.kind !== 'group') continue;
      if (entry.children.some(c => path === c.link || path.startsWith(c.link + '/'))) {
        next[entry.id] = true;
      }
    }
    if (path === '/settings' || path.startsWith('/settings/')) next.settings = true;
    this.expanded.set(next);
  }
}
