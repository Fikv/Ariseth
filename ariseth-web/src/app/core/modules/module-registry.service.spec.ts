import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { API_ORIGIN, MODULES_URL, moduleBadgesUrl } from './module-api';
import { ModuleRegistryService, normalizeModules } from './module-registry.service';
import { HELLO_MODULE_JSON } from './testing/module-fixtures';

describe('ModuleRegistryService', () => {
  let service: ModuleRegistryService;
  let http: HttpTestingController;
  let loggedIn: boolean;

  beforeEach(() => {
    loggedIn = true;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { isLoggedIn: () => loggedIn, getToken: () => (loggedIn ? 't' : null) } }
      ]
    });
    service = TestBed.inject(ModuleRegistryService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('loads active modules and exposes them', () => {
    service.refresh();
    http.expectOne(MODULES_URL).flush([HELLO_MODULE_JSON]);
    http.expectOne(moduleBadgesUrl('hello')).flush({ greetings: 2 });

    expect(service.loaded()).toBeTrue();
    expect(service.error()).toBeNull();
    expect(service.modules().map(m => m.id)).toEqual(['hello']);
    const hello = service.get('hello')!;
    expect(hello.remoteEntry).toBe(`${API_ORIGIN}/modules/hello/ui/t/TICKET/remoteEntry.json`);
    expect(hello.nav.length).toBe(2);
    expect(service.slots('dashboard-card').map(s => s.slot.exposed)).toEqual(['./DashboardCard']);
    expect(service.slots('settings-section').map(s => s.slot.exposed)).toEqual(['./Settings']);
    expect(service.badge('hello', 'greetings')).toBe(2);
  });

  it('handles an empty list', () => {
    service.refresh();
    http.expectOne(MODULES_URL).flush([]);

    expect(service.loaded()).toBeTrue();
    expect(service.modules()).toEqual([]);
    expect(service.hasModules()).toBeFalse();
  });

  it('keeps the app working on HTTP errors: no modules, error recorded', () => {
    service.refresh();
    http.expectOne(MODULES_URL).flush('boom', { status: 500, statusText: 'Server Error' });

    expect(service.loaded()).toBeTrue();
    expect(service.modules()).toEqual([]);
    expect(service.error()).toBe('HTTP 500');
  });

  it('ignores a failing badges endpoint', () => {
    service.refresh();
    http.expectOne(MODULES_URL).flush([HELLO_MODULE_JSON]);
    http.expectOne(moduleBadgesUrl('hello')).flush('no', { status: 404, statusText: 'Not Found' });

    expect(service.modules().length).toBe(1);
    expect(service.badge('hello', 'greetings')).toBeNull();
  });

  it('clears on logout and reloads on the next login', () => {
    service.refresh();
    http.expectOne(MODULES_URL).flush([HELLO_MODULE_JSON]);
    http.expectOne(moduleBadgesUrl('hello')).flush({ greetings: 1 });
    expect(service.modules().length).toBe(1);

    loggedIn = false;
    service.clear();
    expect(service.modules()).toEqual([]);
    expect(service.loaded()).toBeFalse();
    expect(service.badge('hello', 'greetings')).toBeNull();

    service.refresh(); // not logged in: no request
    http.expectNone(MODULES_URL);

    loggedIn = true;
    service.refresh();
    http.expectOne(MODULES_URL).flush([]);
    expect(service.loaded()).toBeTrue();
    expect(service.modules()).toEqual([]);
  });

  it('drops a response that arrives after logout', () => {
    service.refresh();
    const pending = http.expectOne(MODULES_URL);
    service.clear();
    pending.flush([HELLO_MODULE_JSON]);

    expect(service.modules()).toEqual([]);
    expect(service.loaded()).toBeFalse();
  });

  it('normalizes away malformed entries', () => {
    const list = normalizeModules([
      HELLO_MODULE_JSON,
      { ...HELLO_MODULE_JSON }, // duplicate id
      { id: 'Bad Id', remoteEntry: '/x' },
      { id: 'norem' },
      {
        id: 'other',
        remoteEntry: 'http://cdn.test/remoteEntry.json',
        nav: [{ type: 'link', key: 'x', label: { pl: 'X', en: 'X' }, icon: 'x', route: '/m/hello' }],
        slots: [{ type: 'foo', exposed: './Foo' }, { type: 'page', exposed: './Page' }]
      },
      'garbage'
    ]);

    expect(list.map(m => m.id)).toEqual(['hello', 'other']);
    const other = list[1];
    expect(other.remoteEntry).toBe('http://cdn.test/remoteEntry.json');
    expect(other.nav).toEqual([]); // route outside /m/other
    expect(other.slots).toEqual([{ type: 'page', exposed: './Page' }]);
    expect(normalizeModules({ not: 'a list' })).toEqual([]);
  });
});
