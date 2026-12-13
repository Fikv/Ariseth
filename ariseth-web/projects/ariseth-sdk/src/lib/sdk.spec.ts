import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Injector, WritableSignal, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ArisethContext, ArisethNavigation, ArisethToasts } from './context';
import { ModuleGateway } from './gateway';
import { ARISETH_HOST, ArisethHost, ArisethLocale } from './host';
import { provideArisethModule } from './providers';

describe('@ariseth/sdk', () => {
  let locale: WritableSignal<ArisethLocale>;
  let host: ArisethHost;
  let navigate: jasmine.Spy;
  let toast: jasmine.Spy;
  let moduleInjector: Injector;

  beforeEach(() => {
    locale = signal<ArisethLocale>('pl');
    navigate = jasmine.createSpy('navigate').and.resolveTo(true);
    toast = jasmine.createSpy('toast');
    host = {
      apiOrigin: 'http://api.test',
      locale,
      timezone: signal('Europe/Warsaw'),
      user: signal({ login: 'ann', name: 'Ann', initial: 'A' }),
      selectedDate: signal('2026-12-13'),
      navigate,
      toast
    };
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ARISETH_HOST, useValue: host }]
    });
    moduleInjector = Injector.create({
      providers: provideArisethModule('hello'),
      parent: TestBed.inject(Injector)
    });
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('gateway calls /api/modules/{id}/... with locale and timezone headers and no Authorization of its own', () => {
    const gateway = moduleInjector.get(ModuleGateway);
    let body: unknown;
    gateway.get<{ ok: boolean }>('/hello', { params: { a: 1 } }).subscribe(b => (body = b));

    const req = TestBed.inject(HttpTestingController).expectOne(r => r.url === 'http://api.test/api/modules/hello/hello');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('a')).toBe('1');
    expect(req.request.headers.get('X-Ariseth-Locale')).toBe('pl');
    expect(req.request.headers.get('X-Ariseth-Timezone')).toBe('Europe/Warsaw');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({ ok: true });
    expect(body).toEqual({ ok: true });
  });

  it('gateway sends POST bodies and follows the live locale', () => {
    const gateway = moduleInjector.get(ModuleGateway);
    locale.set('en');
    gateway.post('tasks', { title: 'x' }).subscribe();

    const req = TestBed.inject(HttpTestingController).expectOne('http://api.test/api/modules/hello/tasks');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ title: 'x' });
    expect(req.request.headers.get('X-Ariseth-Locale')).toBe('en');
    req.flush({});
  });

  it('context exposes module id, user, locale and selected date from the host', () => {
    const ctx = moduleInjector.get(ArisethContext);
    expect(ctx.moduleId).toBe('hello');
    expect(ctx.user()?.login).toBe('ann');
    expect(ctx.selectedDate()).toBe('2026-12-13');
    locale.set('en');
    expect(ctx.locale()).toBe('en');
  });

  it('navigation is scoped to /m/{id} and toasts go to the host', async () => {
    const nav = moduleInjector.get(ArisethNavigation);
    await nav.toModule('demo');
    await nav.toModule();
    await nav.toHost('/tasks');
    expect(navigate.calls.allArgs()).toEqual([['/m/hello/demo'], ['/m/hello'], ['/tasks']]);

    moduleInjector.get(ArisethToasts).error('boom');
    expect(toast).toHaveBeenCalledWith('boom', 'error');
  });

  it('two modules get separate scoped instances', () => {
    const other = Injector.create({ providers: provideArisethModule('other'), parent: TestBed.inject(Injector) });
    expect(other.get(ModuleGateway).url('/x')).toBe('http://api.test/api/modules/other/x');
    expect(moduleInjector.get(ModuleGateway).url('/x')).toBe('http://api.test/api/modules/hello/x');
  });
});
