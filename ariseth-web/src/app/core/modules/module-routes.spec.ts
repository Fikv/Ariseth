import { Component, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { RouterOutlet, Routes, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ARISETH_HOST, ArisethContext, ArisethHost, ModuleGateway } from '@ariseth/sdk';
import { AuthService } from '../auth/auth.service';
import { I18nService } from '../i18n/i18n.service';
import { MODULES_URL, moduleBadgesUrl } from './module-api';
import { ModuleRegistryService } from './module-registry.service';
import { MODULE_FALLBACK_ROUTE, MODULE_HOST_ROUTE, ModuleRoutesService, pageRoutes } from './module-routes.service';
import { REMOTE_LOADER, RemoteLoader } from './remote-loader';
import { HELLO_MODULE_JSON } from './testing/module-fixtures';

@Component({ standalone: true, imports: [RouterOutlet], template: '<router-outlet></router-outlet>' })
class ShellStubComponent {}

@Component({ standalone: true, template: '<p class="other">other page</p>' })
class OtherComponent {}

@Component({ standalone: true, template: '<p class="fake">page {{ ctx.moduleId }} {{ gateway.url("/x") }}</p>' })
class FakePageComponent {
  readonly ctx = inject(ArisethContext);
  readonly gateway = inject(ModuleGateway);
}

@Component({ standalone: true, template: '<p class="sub">sub page</p>' })
class FakeSubComponent {}

@Component({ standalone: true, template: '<p>never</p>' })
class BoomComponent {
  constructor() {
    throw new Error('boom in constructor');
  }
}

describe('Module page routes (/m/:id)', () => {
  let loader: jasmine.SpyObj<RemoteLoader>;
  let harness: RouterTestingHarness;

  const text = () => (harness.fixture.nativeElement as HTMLElement).textContent ?? '';
  const host: ArisethHost = {
    apiOrigin: 'http://api.test',
    locale: signal('en' as const),
    timezone: signal('UTC'),
    user: signal(null),
    selectedDate: signal('2026-12-13'),
    navigate: () => Promise.resolve(true),
    toast: () => undefined
  };

  beforeEach(async () => {
    loader = jasmine.createSpyObj<RemoteLoader>('RemoteLoader', ['load']);
    const routes: Routes = [
      {
        path: '',
        component: ShellStubComponent,
        data: { [MODULE_HOST_ROUTE]: true },
        children: [{ path: 'other', component: OtherComponent }, MODULE_FALLBACK_ROUTE]
      }
    ];
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isLoggedIn: () => true, getToken: () => null, logout: () => undefined } },
        { provide: ARISETH_HOST, useValue: host },
        { provide: REMOTE_LOADER, useValue: loader }
      ]
    });
    TestBed.inject(I18nService).setLang('en');
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => window.localStorage.removeItem('ariseth-lang'));

  function loadRegistry(list: unknown[] = [HELLO_MODULE_JSON]): void {
    TestBed.inject(ModuleRegistryService).refresh();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne(MODULES_URL).flush(list);
    for (const req of http.match(r => r.url.endsWith('/badges'))) req.flush({});
    TestBed.inject(ModuleRoutesService).sync(TestBed.inject(ModuleRegistryService).modules(), false);
  }

  it('shows "module not available" for an unknown id', async () => {
    loadRegistry();
    await harness.navigateByUrl('/m/nope/deep/path');
    expect(text()).toContain('Module not available');
    expect(text()).toContain('nope');
    expect(loader.load).not.toHaveBeenCalled();
  });

  it('shows a loading state while the registry has not loaded yet', async () => {
    await harness.navigateByUrl('/m/hello');
    expect(text()).toContain('Loading module');
  });

  it('lazy-loads the remote page with module-scoped SDK providers and lets it handle sub-routes', async () => {
    loader.load.and.resolveTo({
      default: [
        { path: '', component: FakePageComponent },
        { path: 'sub', component: FakeSubComponent }
      ]
    });
    loadRegistry();

    await harness.navigateByUrl('/m/hello');
    expect(loader.load).toHaveBeenCalledWith(jasmine.stringMatching(/\/modules\/hello\/ui\/t\/TICKET\/remoteEntry\.json$/), './Page');
    expect(text()).toContain('page hello http://api.test/api/modules/hello/x');

    await harness.navigateByUrl('/m/hello/sub');
    expect(text()).toContain('sub page');
  });

  it('shows the error panel when the remote fails to load, and retry recovers', async () => {
    loader.load.and.rejectWith(new Error('remoteEntry.json 404'));
    loadRegistry();

    await harness.navigateByUrl('/m/hello');
    expect(text()).toContain('Hello could not be loaded');
    expect(text()).toContain('remoteEntry.json 404');

    loader.load.and.resolveTo({ default: [{ path: '', component: FakePageComponent }] });
    const retry = (harness.fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.mod-error__retry')!;
    retry.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(text()).toContain('page hello');
    expect(loader.load).toHaveBeenCalledTimes(2);
  });

  it('isolates a module component that throws while initialising; navigation keeps working', async () => {
    loader.load.and.resolveTo({ default: [{ path: '', component: BoomComponent }] });
    loadRegistry();

    await harness.navigateByUrl('/m/hello');
    harness.detectChanges();
    expect(text()).toContain('Hello could not be loaded');
    expect(text()).toContain('boom in constructor');

    await harness.navigateByUrl('/other');
    expect(text()).toContain('other page');
  });

  it('removes module routes when the registry is cleared', async () => {
    loader.load.and.resolveTo({ default: [{ path: '', component: FakePageComponent }] });
    loadRegistry();
    TestBed.inject(ModuleRegistryService).clear();
    TestBed.inject(ModuleRoutesService).sync([], false);

    await harness.navigateByUrl('/m/hello');
    expect(loader.load).not.toHaveBeenCalled();
    expect(text()).toContain('Loading module');
  });
});

describe('pageRoutes', () => {
  it('accepts default routes, named routes or a component', () => {
    const routes: Routes = [{ path: '', component: FakeSubComponent }];
    expect(pageRoutes({ default: routes })).toBe(routes);
    expect(pageRoutes({ routes })).toBe(routes);
    expect(pageRoutes({ default: FakeSubComponent })).toEqual([{ path: '**', component: FakeSubComponent }]);
    expect(() => pageRoutes({ nothing: 1 })).toThrowError(/neither Routes nor a component/);
  });
});
