import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  afterNextRender,
  computed,
  inject,
  NgZone,
  signal
} from '@angular/core';
import { Router } from '@angular/router';
import {
  LucideArrowRight,
  LucideEye,
  LucideEyeOff,
  LucideLoaderCircle,
  LucideLock,
  LucideUser
} from '@lucide/angular';
import { AuthService } from '../../../../core/auth/auth.service';
import { LocalStorageService } from '../../../../common/local-storage.service';
import { TPipe } from '../../../../core/i18n/t.pipe';
import { I18nService, LANGS, Lang } from '../../../../core/i18n/i18n.service';

interface DialTick {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: 'major' | 'mid' | 'minor';
}

interface DialSegment {
  label: string;
  path: string;
  accent: boolean;
  labelX: number;
  labelY: number;
}

interface StoredPlannerTask {
  title?: string;
  date?: string;
  startTime?: string;
  durationMinutes?: number;
}

const REMEMBER_KEY = 'ariseth-remember-login';
const PLANNER_KEY = 'ariseth-planner-tasks';

const C = 500;
const TICK_OUTER = 488;
const RING_R = 372;

function polar(radius: number, angleDeg: number): [number, number] {
  const rad = (angleDeg - 90) * Math.PI / 180;
  return [C + radius * Math.cos(rad), C + radius * Math.sin(rad)];
}

function eventsKey(n: number): string {
  if (n === 1) return 'auth.eventsOne';
  const tens = n % 100;
  return n % 10 >= 2 && n % 10 <= 4 && (tens < 12 || tens > 14) ? 'auth.eventsFew' : 'auth.eventsMany';
}

function arcPath(radius: number, startDeg: number, endDeg: number): string {
  const [x1, y1] = polar(radius, startDeg);
  const [x2, y2] = polar(radius, endDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

@Component({
  selector: 'app-login-view',
  standalone: true,
  imports: [LucideArrowRight, LucideEye, LucideEyeOff, LucideLoaderCircle, LucideLock, LucideUser, TPipe],
  templateUrl: './login-view.component.html',
  styleUrl: './login-view.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LoginViewComponent {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly storage = inject(LocalStorageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly zone = inject(NgZone);
  private readonly i18n = inject(I18nService);

  readonly loginInput = signal('');
  readonly passwordInput = signal('');
  readonly showPassword = signal(false);
  readonly rememberMe = signal(false);
  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);

  readonly now = signal(new Date());
  private readonly plannerTasks = signal<StoredPlannerTask[]>([]);

  readonly canSubmit = computed(() =>
    !this.loading() && this.loginInput().trim().length > 0 && this.passwordInput().length > 0
  );

  readonly ticks: DialTick[] = Array.from({ length: 120 }, (_, index) => {
    const kind: DialTick['kind'] = index % 10 === 0 ? 'major' : index % 5 === 0 ? 'mid' : 'minor';
    const length = kind === 'major' ? 34 : kind === 'mid' ? 20 : 10;
    const angle = index * 3;
    const [x1, y1] = polar(TICK_OUTER, angle);
    const [x2, y2] = polar(TICK_OUTER - length, angle);
    return { x1, y1, x2, y2, kind };
  });

  readonly segments: DialSegment[] = [
    { label: 'auth.segFocus', start: 3, end: 66, accent: true, labelAngle: 32 },
    { label: 'auth.segBuild', start: 72, end: 172, accent: false, labelAngle: 122 },
    { label: 'auth.segRest', start: 178, end: 262, accent: false, labelAngle: 220 },
    { label: 'auth.segPlan', start: 268, end: 357, accent: false, labelAngle: 312 }
  ].map(segment => {
    const [labelX, labelY] = polar(452, segment.labelAngle);
    return {
      label: segment.label,
      path: arcPath(RING_R, segment.start, segment.end),
      accent: segment.accent,
      labelX,
      labelY
    };
  });

  readonly innerRing = RING_R - 46;
  readonly outerGuide = TICK_OUTER - 46;

  readonly time = computed(() => {
    const now = this.now();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  });

  readonly seconds = computed(() => String(this.now().getSeconds()).padStart(2, '0'));

  readonly hours = computed(() => this.time().slice(0, 2));
  readonly minutes = computed(() => this.time().slice(3, 5));
  readonly clockOffset = signal<number | null>(null);

  readonly dateLabel = computed(() => {
    const now = this.now();
    const locale = this.i18n.locale();
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(now);
    const month = new Intl.DateTimeFormat(locale, { month: 'short' }).format(now).replace('.', '');
    return `${weekday} · ${now.getDate()} ${month}`;
  });

  private readonly todaysEvents = computed(() => {
    const now = this.now();
    const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return this.plannerTasks()
      .filter(task => task.date === key && typeof task.startTime === 'string')
      .sort((first, second) => (first.startTime ?? '').localeCompare(second.startTime ?? ''));
  });

  readonly nextLabel = computed(() => {
    const current = this.time();
    const next = this.todaysEvents().find(task => (task.startTime ?? '') >= current);
    if (!next) return this.i18n.t('auth.nextEmpty');
    return this.i18n.t('auth.next', { title: next.title ?? this.i18n.t('auth.event'), time: next.startTime ?? '' });
  });

  readonly summaryLabel = computed(() => {
    const events = this.todaysEvents();
    if (events.length === 0) return this.i18n.t('auth.noEvents');
    const minutes = events.reduce((sum, task) => sum + (Number(task.durationMinutes) || 0), 0);
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    const planned = hours > 0 ? `${hours}h${rest ? ` ${rest}m` : ''}` : `${rest}m`;
    return this.i18n.t('auth.summary', { count: events.length, events: this.i18n.t(eventsKey(events.length)), planned });
  });

  readonly langs = LANGS;
  readonly lang = this.i18n.lang;

  readonly year = new Date().getFullYear();

  constructor() {
    afterNextRender(() => {
      this.zone.run(() => this.startLiveClock());

      const remembered = this.storage.getItem(REMEMBER_KEY);
      if (remembered) {
        this.loginInput.set(remembered);
        this.rememberMe.set(true);
      }

      try {
        const tasks = JSON.parse(this.storage.getItem(PLANNER_KEY) ?? '[]');
        if (Array.isArray(tasks)) this.plannerTasks.set(tasks);
      } catch {
      }
    });
  }

  private startLiveClock(): void {
    const started = new Date();
    this.now.set(started);
    this.clockOffset.set(+(started.getSeconds() + started.getMilliseconds() / 1000).toFixed(3));
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(() => {
        this.now.set(new Date());
        schedule();
      }, 1015 - (Date.now() % 1000));
    };
    schedule();
    this.destroyRef.onDestroy(() => clearTimeout(timer));
  }

  togglePassword(): void {
    this.showPassword.update(value => !value);
  }

  toggleRemember(): void {
    this.rememberMe.update(value => !value);
  }

  onLogin(): void {
    if (!this.canSubmit()) return;

    const loginObj = {
      login: this.loginInput().trim(),
      password: this.passwordInput(),
    };

    this.loading.set(true);
    this.errorMessage.set(null);

    this.authService.onLogin(loginObj).subscribe({
      next: (resp) => {
        if (this.rememberMe()) {
          this.storage.setItem(REMEMBER_KEY, loginObj.login);
        } else {
          this.storage.removeItem(REMEMBER_KEY);
        }
        this.authService.setToken(resp.token);
        this.loading.set(false);
        this.router.navigate(['/home']);
      },
      error: (err: unknown) => {
        console.error('LOGIN ERROR', err);
        this.loading.set(false);
        this.errorMessage.set(this.describeError(err));
      },
    });
  }

  setLang(lang: Lang): void {
    this.i18n.setLang(lang);
  }

  private describeError(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 0) return 'auth.errOffline';
      if (err.status === 400 || err.status === 401 || err.status === 403) return 'auth.errCreds';
      if (err.status >= 500) return 'auth.errServer';
    }
    return 'auth.errFailed';
  }
}
