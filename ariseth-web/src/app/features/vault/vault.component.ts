import { TitleCasePipe, isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnDestroy, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import {
  LucideArrowDown,
  LucideArrowUp,
  LucideArrowUpRight,
  LucideCheck,
  LucideChevronRight,
  LucideCopy,
  LucideDices,
  LucideDynamicIcon,
  LucideEye,
  LucideEyeOff,
  LucideFilter,
  LucidePlus,
  LucideShield,
  LucideX
} from '@lucide/angular';
import { TPipe } from '../../core/i18n/t.pipe';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import {
  FIELD_LABELS,
  KIND_ICON,
  KIND_LABEL,
  type Strength,
  type VaultFilter,
  type VaultItem,
  type VaultKind,
  generateSecret,
  lastUsedLabel,
  strengthOf
} from './vault.data';

type SortKey = 'name' | 'strength' | 'lastUsed';

interface VaultRow extends VaultItem {
  strength: Strength;
  lastUsed: string;
}

interface ItemDraft {
  name: string;
  kind: VaultKind;
  domain: string;
  username: string;
  secret: string;
  favorite: boolean;
  twoFactor: boolean;
}

const RING_R = 70;
const RING_C = 2 * Math.PI * RING_R;

@Component({
  selector: 'app-vault',
  standalone: true,
  imports: [
    PageHeaderComponent,
    TitleCasePipe,
    LucideDynamicIcon,
    LucidePlus,
    LucideShield,
    LucideChevronRight,
    LucideFilter,
    LucideCopy,
    LucideCheck,
    LucideEye,
    LucideEyeOff,
    LucideArrowUpRight,
    LucideArrowDown,
    LucideArrowUp,
    LucideX,
    LucideDices,
    TPipe
  ],
  templateUrl: './vault.component.html',
  styleUrl: './vault.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class VaultComponent implements OnDestroy {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private timers: ReturnType<typeof setTimeout>[] = [];
  private nextId = 1;

  readonly kindLabel = KIND_LABEL;
  readonly fieldLabels = FIELD_LABELS;
  readonly segments = [0, 1, 2, 3];
  readonly kinds: VaultKind[] = ['login', 'card', 'note', 'api'];
  readonly ringCircumference = RING_C;
  readonly ringRadius = RING_R;

  readonly tabs: { id: VaultFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'login', label: 'Logins' },
    { id: 'card', label: 'Cards' },
    { id: 'note', label: 'Notes' },
    { id: 'favorite', label: 'Favorites' }
  ];

  readonly items = signal<VaultItem[]>([]);
  readonly filter = signal<VaultFilter>('all');
  readonly query = signal('');
  readonly weakOnly = signal(false);
  readonly sort = signal<{ key: SortKey; dir: 1 | -1 }>({ key: 'lastUsed', dir: 1 });
  readonly selectedId = signal<number | null>(null);
  readonly revealed = signal(false);
  /** Key of the control that just copied something ("row-3", "user", "secret"). */
  readonly copied = signal<string | null>(null);
  readonly checking = signal(false);
  readonly lastCheck = signal<string | null>(null);

  readonly editorOpen = signal(false);
  readonly editingId = signal<number | null>(null);
  readonly draft = signal<ItemDraft>(this.emptyDraft());
  readonly draftRevealed = signal(false);

  readonly rows = computed<VaultRow[]>(() =>
    this.items().map(i => ({ ...i, strength: strengthOf(i.secret), lastUsed: lastUsedLabel(i.lastUsedMin) }))
  );

  readonly visibleRows = computed(() => {
    const f = this.filter();
    const q = this.query().trim().toLowerCase();
    const { key, dir } = this.sort();
    return this.rows()
      .filter(r => f === 'all' || (f === 'favorite' ? r.favorite : r.kind === f))
      .filter(r => !this.weakOnly() || r.strength.level === 'weak')
      .filter(r => !q || [r.name, r.username, r.domain].some(v => v.toLowerCase().includes(q)))
      .sort((a, b) => {
        if (key === 'name') return a.name.localeCompare(b.name) * dir;
        if (key === 'strength') return (b.strength.score - a.strength.score) * dir;
        return (a.lastUsedMin - b.lastUsedMin) * dir;
      });
  });

  readonly selected = computed(() => this.rows().find(r => r.id === this.selectedId()) ?? null);

  readonly categories = computed(() => {
    const count = (k: VaultKind) => this.items().filter(i => i.kind === k).length;
    return (['login', 'card', 'note', 'api'] as VaultKind[]).map(kind => ({
      kind,
      label: kind === 'login' ? 'Logins' : kind === 'card' ? 'Cards' : kind === 'note' ? 'Secure notes' : 'API keys',
      icon: KIND_ICON[kind],
      count: count(kind)
    }));
  });

  readonly health = computed(() => {
    const rows = this.rows();
    const weak = rows.filter(r => r.strength.level === 'weak').length;
    const counts = new Map<string, number>();
    rows.forEach(r => counts.set(r.secret, (counts.get(r.secret) ?? 0) + 1));
    const reused = rows.filter(r => (counts.get(r.secret) ?? 0) > 1).length;
    const old = rows.filter(r => r.changedDaysAgo > 365).length;
    const score = Math.max(0, Math.min(100, Math.round(100 - weak * 4 - reused * 2 - old)));
    const summary = score >= 90
      ? 'Your vault is in great shape. Keep it that way.'
      : weak > 0
        ? `Your passwords are in good shape. Fix ${weak} weak ${weak === 1 ? 'one' : 'ones'} to reach 90+.`
        : 'Rotate reused and old passwords to reach 90+.';
    return { score, weak, reused, old, summary, dash: (score / 100) * RING_C };
  });

  // ---- list ----
  setFilter(f: VaultFilter): void {
    this.filter.set(f);
  }

  setQuery(q: string): void {
    this.query.set(q);
  }

  toggleSort(key: SortKey): void {
    this.sort.update(s => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }));
  }

  select(row: VaultItem): void {
    if (this.selectedId() !== row.id) {
      this.selectedId.set(row.id);
      this.revealed.set(false);
    }
  }

  revealRow(row: VaultItem, event: Event): void {
    event.stopPropagation();
    const same = this.selectedId() === row.id;
    this.selectedId.set(row.id);
    this.revealed.set(same ? !this.revealed() : true);
  }

  toggleReveal(): void {
    this.revealed.update(v => !v);
  }

  toggleFavorite(item: VaultItem): void {
    this.items.update(list => list.map(i => (i.id === item.id ? { ...i, favorite: !i.favorite } : i)));
  }

  mask(secret: string): string {
    return '•'.repeat(Math.min(Math.max(secret.length, 8), 16));
  }

  async copy(text: string, key: string, event?: Event, itemId?: number): Promise<void> {
    event?.stopPropagation();
    if (!this.isBrowser || !text) {
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    if (itemId !== undefined) {
      this.items.update(list => list.map(i => (i.id === itemId ? { ...i, lastUsedMin: 0 } : i)));
    }
    this.copied.set(key);
    this.later(() => this.copied() === key && this.copied.set(null), 1400);
  }

  openSite(item: VaultItem): string | null {
    if (item.kind === 'note' || !/\./.test(item.domain)) {
      return null;
    }
    return /^https?:\/\//.test(item.domain) ? item.domain : `https://${item.domain}`;
  }

  runCheck(): void {
    if (this.checking()) {
      return;
    }
    this.checking.set(true);
    this.later(() => {
      this.checking.set(false);
      this.lastCheck.set(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 900);
  }

  // ---- editor ----
  openAdd(): void {
    const f = this.filter();
    this.draft.set({ ...this.emptyDraft(), kind: f === 'all' || f === 'favorite' ? 'login' : f, favorite: f === 'favorite' });
    this.editingId.set(null);
    this.draftRevealed.set(false);
    this.editorOpen.set(true);
  }

  openEdit(item: VaultItem): void {
    const { name, kind, domain, username, secret, favorite, twoFactor } = item;
    this.draft.set({ name, kind, domain, username, secret, favorite, twoFactor });
    this.editingId.set(item.id);
    this.draftRevealed.set(false);
    this.editorOpen.set(true);
  }

  closeEditor(): void {
    this.editorOpen.set(false);
  }

  patchDraft<K extends keyof ItemDraft>(key: K, value: ItemDraft[K]): void {
    this.draft.update(d => ({ ...d, [key]: value }));
  }

  inputValue(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  generate(): void {
    this.patchDraft('secret', generateSecret());
    this.draftRevealed.set(true);
  }

  draftStrength(): Strength {
    return strengthOf(this.draft().secret);
  }

  canSave(): boolean {
    const d = this.draft();
    return d.name.trim().length > 0 && d.secret.length > 0;
  }

  saveDraft(event: Event): void {
    event.preventDefault();
    if (!this.canSave()) {
      return;
    }
    const d = this.draft();
    const clean = { ...d, name: d.name.trim(), domain: d.domain.trim(), username: d.username.trim() };
    const editing = this.editingId();
    if (editing !== null) {
      this.items.update(list => list.map(i => (i.id === editing
        ? { ...i, ...clean, icon: i.kind === clean.kind ? i.icon : KIND_ICON[clean.kind], changedDaysAgo: i.secret === clean.secret ? i.changedDaysAgo : 0 }
        : i)));
    } else {
      const item: VaultItem = { ...clean, id: this.nextId++, lastUsedMin: 0, changedDaysAgo: 0, icon: KIND_ICON[clean.kind] };
      this.items.update(list => [item, ...list]);
      this.selectedId.set(item.id);
      this.revealed.set(false);
      this.filter.set('all');
    }
    this.editorOpen.set(false);
  }

  deleteEditing(): void {
    const id = this.editingId();
    if (id === null) {
      return;
    }
    this.items.update(list => list.filter(i => i.id !== id));
    this.selectedId.set(this.items()[0]?.id ?? null);
    this.editorOpen.set(false);
  }

  ngOnDestroy(): void {
    this.timers.forEach(clearTimeout);
  }

  private later(fn: () => void, ms: number): void {
    this.timers.push(setTimeout(fn, ms));
  }

  private emptyDraft(): ItemDraft {
    return { name: '', kind: 'login', domain: '', username: '', secret: '', favorite: false, twoFactor: false };
  }
}
