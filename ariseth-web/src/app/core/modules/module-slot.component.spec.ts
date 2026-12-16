import { Component, Input, OnInit, inject, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ARISETH_HOST, ArisethContext, ArisethHost } from '@ariseth/sdk';
import { AuthService } from '../auth/auth.service';
import { I18nService } from '../i18n/i18n.service';
import { MODULES_URL } from './module-api';
import { ModuleRegistryService } from './module-registry.service';
import { ModuleSlotComponent } from './module-slot.component';
import { ModuleSlotType } from './module.types';
import { REMOTE_LOADER, RemoteLoader } from './remote-loader';
import { HELLO_MODULE_JSON } from './testing/module-fixtures';

@Component({ standalone: true, template: '<p class="widget">widget {{ ctx.moduleId }} {{ date }}</p>' })
class WidgetComponent {
  readonly ctx = inject(ArisethContext);
  @Input() date: string | null = null;
}

@Component({ standalone: true, template: '<p class="card">card</p>' })
class CardWithoutDateComponent {}

@Component({ standalone: true, template: '<p>never</p>' })
class ThrowOnInitComponent implements OnInit {
  ngOnInit(): void {
    throw new Error('init failed');
  }
}

@Component({
  standalone: true,
  imports: [ModuleSlotComponent],
  template: `<div class="outer"><app-module-slot [type]="type" [date]="date"></app-module-slot></div>`
})
class HostComponent {
  type: ModuleSlotType = 'day-context';
  date: string | null = '2026-12-01';
}

describe('ModuleSlotComponent', () => {
  let loader: jasmine.SpyObj<RemoteLoader>;
  let fixture: ComponentFixture<HostComponent>;

  const host: ArisethHost = {
    apiOrigin: 'http://api.test',
    locale: signal('en' as const),
    timezone: signal('UTC'),
    user: signal(null),
    selectedDate: signal('2026-12-13'),
    navigate: () => Promise.resolve(true),
    toast: () => undefined
  };
  const el = () => fixture.nativeElement as HTMLElement;

  beforeEach(() => {
    loader = jasmine.createSpyObj<RemoteLoader>('RemoteLoader', ['load']);
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isLoggedIn: () => true, getToken: () => null } },
        { provide: ARISETH_HOST, useValue: host },
        { provide: REMOTE_LOADER, useValue: loader }
      ]
    });
    TestBed.inject(I18nService).setLang('en');
    fixture = TestBed.createComponent(HostComponent);
  });

  afterEach(() => window.localStorage.removeItem('ariseth-lang'));

  function loadRegistry(): void {
    TestBed.inject(ModuleRegistryService).refresh();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(MODULES_URL).flush([HELLO_MODULE_JSON]);
    for (const req of http.match(r => r.url.endsWith('/badges'))) req.flush({});
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('renders nothing (no box, no children) when no module contributes', async () => {
    await settle();
    const slot = el().querySelector('app-module-slot')!;
    expect(slot.children.length).toBe(0);
    expect(getComputedStyle(slot).display).toBe('contents');
    expect(loader.load).not.toHaveBeenCalled();
  });

  it('renders nothing for a slot type the active modules do not contribute to', async () => {
    fixture.componentInstance.type = 'dashboard-card';
    TestBed.inject(ModuleRegistryService).refresh();
    TestBed.inject(HttpTestingController)
      .expectOne(MODULES_URL)
      .flush([{ ...HELLO_MODULE_JSON, nav: [], slots: [{ type: 'page', exposed: './Page' }] }]);
    await settle();

    expect(TestBed.inject(ModuleRegistryService).modules().length).toBe(1);
    expect(el().querySelector('app-module-slot')!.children.length).toBe(0);
    expect(loader.load).not.toHaveBeenCalled();
  });

  it('loads the exposed widget with module-scoped SDK context and the selected date', async () => {
    loader.load.and.resolveTo({ default: WidgetComponent });
    loadRegistry();
    await settle();

    expect(loader.load).toHaveBeenCalledWith(jasmine.stringMatching(/remoteEntry\.json$/), './DayContext');
    expect(el().querySelector('.widget')?.textContent).toBe('widget hello 2026-12-01');

    fixture.componentInstance.date = '2026-12-02';
    await settle();
    expect(el().querySelector('.widget')?.textContent).toBe('widget hello 2026-12-02');
  });

  it('skips the date input for widgets that do not declare it', async () => {
    loader.load.and.resolveTo({ DashboardCard: CardWithoutDateComponent });
    loadRegistry();
    await settle();
    expect(el().querySelector('.card')?.textContent).toBe('card');
  });

  it('shows an inline error panel with the module name when the remote fails, and retry recovers', async () => {
    loader.load.and.rejectWith(new Error('chunk failed'));
    loadRegistry();
    await settle();

    expect(el().textContent).toContain('Hello could not be loaded');
    expect(el().textContent).toContain('chunk failed');

    loader.load.and.resolveTo({ default: WidgetComponent });
    el().querySelector<HTMLButtonElement>('.mod-error__retry')!.click();
    await settle();
    expect(el().querySelector('.widget')).not.toBeNull();
    expect(el().querySelector('app-module-error-panel')).toBeNull();
  });

  it('shows the error panel when the widget throws while initialising', async () => {
    loader.load.and.resolveTo({ default: ThrowOnInitComponent });
    loadRegistry();
    await settle();

    expect(el().textContent).toContain('init failed');
    expect(el().querySelector('.outer')).not.toBeNull();
  });

  it('shows the error panel when the exposed entry has no component', async () => {
    loader.load.and.resolveTo({ notAComponent: 42 });
    loadRegistry();
    await settle();
    expect(el().textContent).toContain('does not export a component');
  });
});
