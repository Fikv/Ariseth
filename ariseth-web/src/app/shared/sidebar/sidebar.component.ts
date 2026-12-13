import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  computed,
  effect,
  inject,
  signal,
  untracked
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
import { ModuleRegistryService } from '../../core/modules/module-registry.service';
import { resolveModuleIcon } from '../../core/modules/module-icons';
import { ActiveModule, LocalizedText, ModuleNavLink } from '../../core/modules/module.types';

interface NavLink {
  kind: 'link';
  /** i18n key for core entries; unique `m:<moduleId>:...` key for module entries. */
  key: string;
  icon: LucideIconInput;
  link: string;
  fragment?: string;
  /** `'tasks'` (shell task badge) or a module badge `<moduleId>:<badgeKey>`. */
  badge?: string;
  trackActive?: boolean;
  /** Module entries carry their own pl/en label instead of an i18n key. */
  label?: LocalizedText;
}

interface NavGroup {
  kind: 'group';
  /** `planner` / `settings` for core groups, `m:<moduleId>:<key>` for module groups. */
  id: string;
  key: string;
  icon: LucideIconInput;
  children: NavLink[];
  label?: LocalizedText;
}

type NavEntry = NavLink | NavGroup;

function moduleNavEntries(module: ActiveModule): NavEntry[] {
  const toLink = (l: ModuleNavLink, prefix: string): NavLink => ({
    kind: 'link',
    key: `${prefix}:${l.key}`,
    icon: resolveModuleIcon(l.icon),
    link: l.route,
    label: l.label,
    ...(l.badge ? { badge: `${module.id}:${l.badge}` } : {})
  });
  const base = `m:${module.id}`;
  return module.nav.map((e): NavEntry =>
    e.type === 'group'
      ? {
          kind: 'group',
          id: `${base}:${e.key}`,
          key: `${base}:${e.key}`,
          icon: resolveModuleIcon(e.icon),
          label: e.label,
          children: e.children.map(c => toLink(c, `${base}:${e.key}`))
        }
      : toLink(e, base)
  );
}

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
  readonly modules = inject(ModuleRegistryService);
  private readonly expanded = signal<Record<string, boolean>>({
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

  /** Module nav entries from the registry, after the core entries (core order and markup unchanged). */
  readonly moduleEntries = computed<NavEntry[]>(() => this.modules.modules().flatMap(moduleNavEntries));

  readonly allEntries = computed<NavEntry[]>(() => [...this.entries, ...this.moduleEntries()]);

  private readonly moduleLabels = computed(() => {
    const labels = new Map<string, LocalizedText>();
    for (const entry of this.moduleEntries()) {
      if (entry.label) labels.set(entry.key, entry.label);
      if (entry.kind === 'group') {
        for (const child of entry.children) if (child.label) labels.set(child.key, child.label);
      }
    }
    return labels;
  });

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
    // Module entries arrive after the first render: expand a module group if the current URL is inside it.
    effect(() => {
      this.moduleEntries();
      untracked(() => this.syncExpandedFromRoute());
    }, { allowSignalWrites: true });
  }

  readonly plannerPending = computed(() => {
    const n = this.shell.taskBadge();
    return n !== null && n > 0 && !this.isExpanded('planner');
  });

  isExpanded(id: string): boolean {
    return this.expanded()[id] === true;
  }

  toggleGroup(id: string): void {
    this.expanded.update(s => ({ ...s, [id]: !s[id] }));
  }

  /** Visible label: module pl/en text for the current language, else the i18n key. Switches live. */
  labelOf(entry: NavLink | NavGroup): string {
    return entry.label ? this.modules.label(entry.label) : this.i18n.t(entry.key);
  }

  badgeOf(link: NavLink): number | null {
    if (!link.badge) return null;
    if (link.badge === 'tasks') return this.shell.taskBadge();
    return this.modules.badges()[link.badge] ?? null;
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
    if (!key) return '';
    const label = this.moduleLabels().get(key);
    return label ? this.modules.label(label) : this.i18n.t(key);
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
    this.modules.clear();
    this.currentUser.refresh();
    this.router.navigate(['/login']);
  }

  private syncExpandedFromRoute(): void {
    const path = this.url().split('?')[0].split('#')[0];
    const next = { ...this.expanded() };
    for (const entry of this.allEntries()) {
      if (entry.kind !== 'group') continue;
      if (entry.children.some(c => path === c.link || path.startsWith(c.link + '/'))) {
        next[entry.id] = true;
      }
    }
    if (path === '/settings' || path.startsWith('/settings/')) next['settings'] = true;
    this.expanded.set(next);
  }
}
