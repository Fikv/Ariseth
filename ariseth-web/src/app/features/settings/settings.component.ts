import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnDestroy,
  PLATFORM_ID,
  computed,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import {
  LucideBell,
  LucideCheck,
  LucideCloud,
  LucideCode,
  LucideDynamicIcon,
  LucideFlame,
  LucideGlobe,
  LucideKeyRound,
  LucideLogOut,
  LucideMail,
  LucidePencil,
  LucideShield,
  LucideSmartphone,
  LucideTrendingUp,
  LucideX,
  type LucideIconInput
} from '@lucide/angular';
import { AuthService } from '../../core/auth/auth.service';
import { TPipe } from '../../core/i18n/t.pipe';
import { AccentService } from '../../core/theme/accent.service';
import { ThemeService } from '../../core/theme/theme.service';
import { AccentPickerComponent } from '../../shared/accent-picker/accent-picker.component';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { CurrentUserService } from '../../shared/user/current-user.service';
import { DropboxStatus, NoteService } from '../notes/note.service';
import {
  AppearancePrefsService,
  FONT_MAX,
  FONT_MIN,
  type Density,
  type ThemeMode
} from './appearance-prefs.service';

type Channel = 'push' | 'email';
type NotificationId = 'tasks' | 'summary' | 'habits' | 'security' | 'weekly';
type NotificationPrefs = Record<Channel, Record<NotificationId, boolean>>;

interface Session {
  id: number;
  name: string;
  meta: string;
  icon: LucideIconInput;
  current?: boolean;
}

const NOTIFY_KEY = 'ariseth-notifications';
const TWO_FA_KEY = 'ariseth-2fa';
const DISPLAY_NAME_KEY = 'ariseth-display-name';

const DEFAULT_NOTIFY: NotificationPrefs = {
  push: { tasks: true, summary: true, habits: true, security: true, weekly: false },
  email: { tasks: false, summary: true, habits: false, security: true, weekly: true }
};

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [
    PageHeaderComponent,
    AccentPickerComponent,
    LucideDynamicIcon,
    LucideCheck,
    LucideCloud,
    LucidePencil,
    LucideLogOut,
    LucideShield,
    LucideKeyRound,
    LucideX,
    TPipe
  ],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SettingsComponent implements OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly notesApi = inject(NoteService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private savedTimer?: ReturnType<typeof setTimeout>;

  readonly currentUser = inject(CurrentUserService);
  readonly theme = inject(ThemeService);
  readonly accent = inject(AccentService);
  readonly prefs = inject(AppearancePrefsService);

  readonly dropbox = signal<DropboxStatus | null>(null);
  readonly dropboxBusy = signal(false);
  readonly dropboxMessage = signal<string | null>(null);
  readonly dbxKey = signal('');
  readonly dbxSecret = signal('');
  readonly dbxRoot = signal('/DropsyncFiles');
  readonly dbxHasSecret = signal(false);
  /** Advanced: paste App key/secret (kept alongside env-based Connect). */
  readonly dbxKeysOpen = signal(false);
  readonly dropboxOk = computed(() => {
    const m = this.dropboxMessage();
    return m === 'ok' || (m != null && m.startsWith('Synced')) || m === 'Credentials saved';
  });
  readonly canConnectDropbox = computed(() => {
    const s = this.dropbox();
    if (s?.configured) return true;
    return this.dbxKey().trim().length > 0 && (this.dbxSecret().trim().length > 0 || this.dbxHasSecret());
  });

  readonly fontMin = FONT_MIN;
  readonly fontMax = FONT_MAX;

  // ---- profile ----
  readonly displayName = signal<string | null>(this.read(DISPLAY_NAME_KEY));
  readonly name = computed(() => this.displayName() || this.currentUser.user().name);
  readonly initial = computed(() => this.name().charAt(0).toUpperCase());
  readonly editingProfile = signal(false);
  readonly nameDraft = signal('');
  readonly stats = [
    { value: '248', label: 'Tasks' },
    { value: '21d', label: 'Streak' },
    { value: '64', label: 'Notes' }
  ];

  // ---- security ----
  readonly twoFactor = signal(this.read(TWO_FA_KEY) !== 'off');
  readonly sessions = signal<Session[]>([
    { id: 1, name: 'This browser', meta: 'Current session', icon: LucideGlobe, current: true },
    { id: 2, name: 'Android app', meta: 'Last seen 2h ago', icon: LucideSmartphone },
    { id: 3, name: 'CLI token', meta: 'Last used 3d ago', icon: LucideCode }
  ]);
  readonly passwordFormOpen = signal(false);
  readonly passwordMessage = signal<string | null>(null);

  // ---- appearance ----
  readonly themeModes: { id: ThemeMode; label: string }[] = [
    { id: 'dark', label: 'Dark' },
    { id: 'light', label: 'Light' },
    { id: 'system', label: 'System' }
  ];
  readonly densities: { id: Density; label: string }[] = [
    { id: 'compact', label: 'Compact' },
    { id: 'comfort', label: 'Comfort' },
    { id: 'roomy', label: 'Roomy' }
  ];
  /** Mini bar chart heights for the accent preview. */
  readonly bars = [38, 62, 46, 80, 54, 100, 70];
  readonly compareTiles = computed(() =>
    this.accent.presets.map(p => {
      const pal = AccentService.paletteFor(p.hex);
      return {
        ...p,
        style: `--accent:${pal.accent};--accent-ink:${pal.ink};--accent-soft:${pal.soft};--accent-strong:${pal.strong};--accent-tint:${pal.tint}`
      };
    })
  );
  readonly previewToggle = signal(true);
  readonly previewTab = signal(0);

  // ---- notifications ----
  readonly channel = signal<Channel>('push');
  readonly notify = signal<NotificationPrefs>(this.readNotify());
  readonly notificationRows: { id: NotificationId; title: string; hint: string; icon: LucideIconInput }[] = [
    { id: 'tasks', title: 'Task reminders', hint: '15 minutes before a task is due', icon: LucideBell },
    { id: 'summary', title: 'Daily summary', hint: 'Every morning at 7:00 with your plan', icon: LucideMail },
    { id: 'habits', title: 'Habit nudges', hint: 'Gentle reminder if a streak is at risk', icon: LucideFlame },
    { id: 'security', title: 'Security alerts', hint: 'New sign-ins and vault changes', icon: LucideShield },
    { id: 'weekly', title: 'Weekly report', hint: 'Summary of your week every Sunday evening', icon: LucideTrendingUp }
  ];

  readonly saved = signal(false);

  constructor() {
    if (this.isBrowser) {
      const params = this.route.snapshot.queryParamMap;
      const dbx = params.get('dropbox');
      if (dbx === 'ok') this.dropboxMessage.set('ok');
      else if (dbx === 'error') this.dropboxMessage.set(params.get('reason') ?? 'error');
      this.refreshDropbox();
    }
  }

  saveDropboxConfig(event?: Event): void {
    event?.preventDefault();
    const key = this.dbxKey().trim();
    if (!key) {
      this.dropboxMessage.set('App key is required');
      return;
    }
    const secret = this.dbxSecret().trim();
    if (!secret && !this.dbxHasSecret()) {
      this.dropboxMessage.set('App secret is required');
      return;
    }
    this.dropboxBusy.set(true);
    this.notesApi
      .saveDropboxConfig({
        appKey: key,
        appSecret: secret || undefined,
        rootPath: this.dbxRoot().trim()
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: cfg => {
          this.dropboxBusy.set(false);
          this.dbxSecret.set('');
          this.dbxHasSecret.set(cfg.hasSecret);
          this.dbxKey.set(cfg.appKey);
          this.dbxRoot.set(cfg.rootPath);
          this.dropboxMessage.set('Credentials saved');
          this.refreshDropbox();
        },
        error: err => {
          this.dropboxBusy.set(false);
          this.dropboxMessage.set(err?.error?.message ?? 'Save failed');
        }
      });
  }

  connectDropbox(): void {
    const runAuthorize = () => {
      this.notesApi
        .authorizeUrl()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: ({ url }) => {
            window.location.href = url;
          },
          error: err => {
            this.dropboxBusy.set(false);
            this.dropboxMessage.set(err?.error?.message ?? 'Authorize failed');
          }
        });
    };

    this.dropboxBusy.set(true);
    if (this.dropbox()?.configured) {
      runAuthorize();
      return;
    }
    // Save draft credentials first, then OAuth
    const key = this.dbxKey().trim();
    const secret = this.dbxSecret().trim();
    this.notesApi
      .saveDropboxConfig({
        appKey: key,
        appSecret: secret || undefined,
        rootPath: this.dbxRoot().trim()
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => runAuthorize(),
        error: err => {
          this.dropboxBusy.set(false);
          this.dropboxMessage.set(err?.error?.message ?? 'Save failed');
        }
      });
  }

  syncDropbox(): void {
    this.dropboxBusy.set(true);
    this.notesApi
      .sync()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: r => {
          this.dropboxBusy.set(false);
          this.dropboxMessage.set(`Synced ${r.upserted} notes`);
          this.refreshDropbox();
        },
        error: err => {
          this.dropboxBusy.set(false);
          this.dropboxMessage.set(err?.error?.message ?? 'Sync failed');
        }
      });
  }

  disconnectDropbox(): void {
    this.dropboxBusy.set(true);
    this.notesApi
      .disconnect()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.dropboxBusy.set(false);
          this.dropboxMessage.set(null);
          this.refreshDropbox();
        },
        error: () => {
          this.dropboxBusy.set(false);
          this.dropboxMessage.set('Disconnect failed');
        }
      });
  }

  private refreshDropbox(): void {
    this.notesApi
      .dropboxStatus()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: s => this.dropbox.set(s),
        error: () => this.dropbox.set(null)
      });
    this.notesApi
      .dropboxConfig()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: cfg => {
          this.dbxKey.set(cfg.appKey ?? '');
          this.dbxRoot.set(cfg.rootPath || '/DropsyncFiles');
          this.dbxHasSecret.set(cfg.hasSecret);
          // Open key form when nothing is configured yet so Connect can be set up
          if (!cfg.configured) this.dbxKeysOpen.set(true);
        },
        error: () => {
          this.dbxKeysOpen.set(true);
        }
      });
  }

  // ---- profile ----
  startEditProfile(): void {
    this.nameDraft.set(this.name());
    this.editingProfile.set(true);
  }

  saveProfile(event?: Event): void {
    event?.preventDefault();
    const value = this.nameDraft().trim();
    const fallback = this.currentUser.user().name;
    this.displayName.set(value && value !== fallback ? value : null);
    this.write(DISPLAY_NAME_KEY, this.displayName());
    this.editingProfile.set(false);
  }

  signOut(): void {
    this.auth.logout();
    this.currentUser.refresh();
    this.router.navigate(['/login']);
  }

  // ---- security ----
  toggleTwoFactor(): void {
    this.twoFactor.update(v => !v);
    this.write(TWO_FA_KEY, this.twoFactor() ? 'on' : 'off');
  }

  revoke(session: Session): void {
    this.sessions.update(list => list.filter(s => s.id !== session.id));
  }

  togglePasswordForm(): void {
    this.passwordFormOpen.update(v => !v);
    this.passwordMessage.set(null);
  }

  submitPassword(event: Event, current: string, next: string, confirm: string): void {
    event.preventDefault();
    if (!current || !next) {
      this.passwordMessage.set('Fill in both passwords.');
    } else if (next.length < 8) {
      this.passwordMessage.set('The new password needs at least 8 characters.');
    } else if (next !== confirm) {
      this.passwordMessage.set('The passwords don’t match.');
    } else {
      this.passwordMessage.set('Changing the password isn’t connected to the server yet.');
    }
  }

  // ---- appearance ----
  onFontSize(event: Event): void {
    this.prefs.applyFontSize(Number((event.target as HTMLInputElement).value));
  }

  fontPercent(): number {
    return ((this.prefs.fontSize() - FONT_MIN) / (FONT_MAX - FONT_MIN)) * 100;
  }

  // ---- notifications ----
  toggleNotification(id: NotificationId): void {
    const ch = this.channel();
    this.notify.update(n => ({ ...n, [ch]: { ...n[ch], [id]: !n[ch][id] } }));
    this.write(NOTIFY_KEY, JSON.stringify(this.notify()));
  }

  // ---- header CTA ----
  saveAll(): void {
    if (this.editingProfile()) {
      this.saveProfile();
    }
    this.write(NOTIFY_KEY, JSON.stringify(this.notify()));
    this.saved.set(true);
    clearTimeout(this.savedTimer);
    this.savedTimer = setTimeout(() => this.saved.set(false), 1800);
  }

  inputValue(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  ngOnDestroy(): void {
    clearTimeout(this.savedTimer);
  }

  private readNotify(): NotificationPrefs {
    const raw = this.read(NOTIFY_KEY);
    if (!raw) return structuredClone(DEFAULT_NOTIFY);
    try {
      const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
      return {
        push: { ...DEFAULT_NOTIFY.push, ...parsed.push },
        email: { ...DEFAULT_NOTIFY.email, ...parsed.email }
      };
    } catch {
      return structuredClone(DEFAULT_NOTIFY);
    }
  }

  private read(key: string): string | null {
    if (!this.isBrowser) return null;
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private write(key: string, value: string | null): void {
    if (!this.isBrowser) return;
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch {
      /* storage unavailable */
    }
  }
}
