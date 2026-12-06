import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  PLATFORM_ID,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked
} from '@angular/core';
import { Router } from '@angular/router';
import {
  LucideActivity,
  LucideBook,
  LucideCalendar,
  LucideChevronDown,
  LucideChevronUp,
  LucideCircleDollarSign,
  LucideDynamicIcon,
  LucideFileText,
  LucideList,
  LucideSettings,
  LucideSquareCheckBig,
  LucideUser,
  LucideX,
  type LucideIconInput
} from '@lucide/angular';
import { I18nService } from '../../core/i18n/i18n.service';
import { TPipe } from '../../core/i18n/t.pipe';
import { QuickDialService } from './quick-dial.service';

interface DialItem {
  labelKey: string;
  route: string;
  icon: LucideIconInput;
}

interface DialSegment extends DialItem {
  index: number;
  path: string;
  x: number;
  y: number;
}

const ITEMS: readonly DialItem[] = [
  { labelKey: 'dial.planner', route: '/planner', icon: LucideCalendar },
  { labelKey: 'dial.tasks', route: '/tasks', icon: LucideSquareCheckBig },
  { labelKey: 'dial.habits', route: '/habits', icon: LucideActivity },
  { labelKey: 'nav.finance', route: '/finance', icon: LucideCircleDollarSign },
  { labelKey: 'dial.settings', route: '/settings', icon: LucideSettings },
  { labelKey: 'dial.profile', route: '/settings', icon: LucideUser },
  { labelKey: 'dial.notes', route: '/notes', icon: LucideFileText },
  { labelKey: 'dial.journal', route: '/journal', icon: LucideBook }
];

const COUNT = ITEMS.length;
const STEP_DEG = 360 / COUNT;
const C = 200;
const R_OUT = 192;
const R_IN = 112;
const GAP = 7;
const WHEEL_COOLDOWN_MS = 140;

@Component({
  selector: 'app-quick-dial',
  standalone: true,
  imports: [LucideDynamicIcon, LucideList, LucideX, LucideChevronUp, LucideChevronDown, TPipe],
  templateUrl: './quick-dial.component.html',
  styleUrl: './quick-dial.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class QuickDialComponent {
  private readonly router = inject(Router);
  private readonly dial = inject(QuickDialService);
  readonly i18n = inject(I18nService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private lastWheel = 0;
  private returnFocus: HTMLElement | null = null;

  @ViewChild('panel') private panel?: ElementRef<HTMLElement>;

  readonly isOpen = this.dial.isOpen;

  private readonly step = signal(0);
  readonly active = computed(() => ((this.step() % COUNT) + COUNT) % COUNT);
  readonly rotation = computed(() => -this.step() * STEP_DEG);

  readonly segments: readonly DialSegment[] = ITEMS.map((item, index) => {
    const mid = index * STEP_DEG;
    const iconR = (R_OUT + R_IN) / 2;
    const [x, y] = polar(iconR, mid);
    return {
      ...item,
      index,
      path: segmentPath(mid - STEP_DEG / 2, mid + STEP_DEG / 2),
      x: (x / 400) * 100,
      y: (y / 400) * 100
    };
  });

  readonly labels = computed(() => {
    const active = this.active();
    return this.segments.map(seg => {
      let d = (seg.index - active + COUNT) % COUNT;
      if (d > COUNT / 2) d -= COUNT;
      const abs = Math.abs(d);
      return {
        ...seg,
        offset: d,
        visible: abs <= 2,
        transform: `translateY(calc(-50% + ${d * 84}px)) translateX(${-abs * abs * 14}px) rotate(${d * 6}deg) scale(${1 - abs * 0.06})`,
        opacity: abs === 0 ? 1 : abs === 1 ? 0.7 : abs === 2 ? 0.3 : 0
      };
    });
  });

  constructor() {
    effect(
      () => {
        const open = this.isOpen();
        untracked(() => (open ? this.onOpened() : this.onClosed()));
      },
      { allowSignalWrites: true }
    );
  }

  open(): void {
    this.dial.open();
  }

  close(): void {
    this.dial.close();
  }

  toggle(): void {
    this.dial.toggle();
  }

  next(): void {
    this.step.update(s => s + 1);
  }

  prev(): void {
    this.step.update(s => s - 1);
  }

  select(index: number): void {
    let diff = (index - this.active() + COUNT) % COUNT;
    if (diff > COUNT / 2) diff -= COUNT;
    this.step.update(s => s + diff);
  }

  pick(index: number): void {
    if (index === this.active()) {
      this.go();
    } else {
      this.select(index);
    }
  }

  go(index = this.active()): void {
    const item = ITEMS[index];
    this.close();
    void this.router.navigateByUrl(item.route);
  }

  onWheel(event: WheelEvent): void {
    event.preventDefault();
    const now = Date.now();
    if (Math.abs(event.deltaY) < 4 || now - this.lastWheel < WHEEL_COOLDOWN_MS) {
      return;
    }
    this.lastWheel = now;
    if (event.deltaY > 0) this.next();
    else this.prev();
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.altKey && (event.code === 'Space' || event.key === ' ')) {
      event.preventDefault();
      this.toggle();
      return;
    }
    if (!this.isOpen()) {
      return;
    }
    switch (event.key) {
      case 'Escape':
        this.close();
        break;
      case 'ArrowDown':
      case 'ArrowRight':
        this.next();
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        this.prev();
        break;
      case 'Enter':
        if ((event.target as Element | null)?.closest?.('button')) return;
        this.go();
        break;
      default:
        if (/^[1-8]$/.test(event.key)) {
          this.select(Number(event.key) - 1);
          break;
        }
        return;
    }
    event.preventDefault();
  }

  private onOpened(): void {
    const url = this.router.url.split(/[?#]/)[0];
    const match = ITEMS.findIndex(i => i.route === url);
    if (match >= 0) {
      this.select(match);
    }
    if (!this.isBrowser) return;
    const current = document.activeElement;
    this.returnFocus = current instanceof HTMLElement ? current : null;
    setTimeout(() => this.panel?.nativeElement.focus());
  }

  private onClosed(): void {
    if (!this.isBrowser || !this.returnFocus) return;
    const target = this.returnFocus;
    this.returnFocus = null;
    setTimeout(() => target.focus());
  }
}

function polar(r: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [C + r * Math.cos(rad), C + r * Math.sin(rad)];
}

function segmentPath(a0: number, a1: number): string {
  const outOff = (Math.asin(GAP / 2 / R_OUT) * 180) / Math.PI;
  const inOff = (Math.asin(GAP / 2 / R_IN) * 180) / Math.PI;
  const f = (n: number) => n.toFixed(2);
  const [ox0, oy0] = polar(R_OUT, a0 + outOff);
  const [ox1, oy1] = polar(R_OUT, a1 - outOff);
  const [ix1, iy1] = polar(R_IN, a1 - inOff);
  const [ix0, iy0] = polar(R_IN, a0 + inOff);
  return (
    `M ${f(ox0)} ${f(oy0)} A ${R_OUT} ${R_OUT} 0 0 1 ${f(ox1)} ${f(oy1)} ` +
    `L ${f(ix1)} ${f(iy1)} A ${R_IN} ${R_IN} 0 0 0 ${f(ix0)} ${f(iy0)} Z`
  );
}
