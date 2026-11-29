import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  afterNextRender,
  computed,
  inject,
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

/** Dial geometry (SVG viewBox 0 0 1000 1000). */
const C = 500;
const TICK_OUTER = 488;
const RING_R = 372;

function polar(radius: number, angleDeg: number): [number, number] {
  const rad = (angleDeg - 90) * Math.PI / 180;
  return [C + radius * Math.cos(rad), C + radius * Math.sin(rad)];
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

  /* ---------- dial ---------- */
  readonly ticks: DialTick[] = Array.from({ length: 120 }, (_, index) => {
    const kind: DialTick['kind'] = index % 10 === 0 ? 'major' : index % 5 === 0 ? 'mid' : 'minor';
    const length = kind === 'major' ? 34 : kind === 'mid' ? 20 : 10;
    const angle = index * 3;
    const [x1, y1] = polar(TICK_OUTER, angle);
    const [x2, y2] = polar(TICK_OUTER - length, angle);
    return { x1, y1, x2, y2, kind };
  });

  readonly segments: DialSegment[] = [
    { label: 'Focus', start: 3, end: 66, accent: true, labelAngle: 32 },
    { label: 'Build', start: 72, end: 172, accent: false, labelAngle: 122 },
    { label: 'Rest', start: 178, end: 262, accent: false, labelAngle: 220 },
    { label: 'Plan', start: 268, end: 357, accent: false, labelAngle: 312 }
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

  /** Live second marker on the ring (polar() already maps 0° to 12 o'clock). */
  readonly secondDot = computed(() => {
    const now = this.now();
    const angle = (now.getSeconds() + now.getMilliseconds() / 1000) * 6;
    const [x, y] = polar(RING_R, angle);
    return { x, y };
  });

  readonly dateLabel = computed(() => {
    const now = this.now();
    const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(now);
    const month = new Intl.DateTimeFormat('en-US', { month: 'short' }).format(now);
    return `${weekday} · ${month} ${now.getDate()}`;
  });

  /** Today's planner events stored on this device (read-only, no account data). */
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
    return next ? `Next · ${next.title ?? 'Event'} ${next.startTime}` : 'Next · Plan your day';
  });

  readonly summaryLabel = computed(() => {
    const events = this.todaysEvents();
    if (events.length === 0) return 'No events today';
    const minutes = events.reduce((sum, task) => sum + (Number(task.durationMinutes) || 0), 0);
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    const planned = hours > 0 ? `${hours}h${rest ? ` ${rest}m` : ''}` : `${rest}m`;
    return `${events.length} ${events.length === 1 ? 'event' : 'events'} · ${planned} planned`;
  });

  readonly year = new Date().getFullYear();

  constructor() {
    afterNextRender(() => {
      this.startLiveClock();

      const remembered = this.storage.getItem(REMEMBER_KEY);
      if (remembered) {
        this.loginInput.set(remembered);
        this.rememberMe.set(true);
      }

      try {
        const tasks = JSON.parse(this.storage.getItem(PLANNER_KEY) ?? '[]');
        if (Array.isArray(tasks)) this.plannerTasks.set(tasks);
      } catch {
        /* ignore malformed planner data */
      }
    });
  }

  /** Tick every second, aligned to the wall-clock second boundary. */
  private startLiveClock(): void {
    const tick = () => this.now.set(new Date());
    tick();
    const align = window.setTimeout(() => {
      tick();
      const timer = window.setInterval(tick, 1000);
      this.destroyRef.onDestroy(() => clearInterval(timer));
    }, 1000 - (Date.now() % 1000));
    this.destroyRef.onDestroy(() => clearTimeout(align));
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

  private describeError(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 0) return "Can't reach the server. Check your connection and try again.";
      if (err.status === 400 || err.status === 401 || err.status === 403) return 'Wrong login or password.';
      if (err.status >= 500) return 'The server had a problem. Try again in a moment.';
    }
    return 'Sign in failed. Try again.';
  }
}
