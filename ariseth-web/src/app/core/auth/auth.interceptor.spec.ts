import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';

import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';

describe('authInterceptor', () => {
  let http: HttpClient;
  let ctrl: HttpTestingController;
  let token: string | null;
  let logout: jasmine.Spy;
  let navigateByUrl: jasmine.Spy;

  beforeEach(() => {
    token = null;
    logout = jasmine.createSpy('logout');
    navigateByUrl = jasmine.createSpy('navigateByUrl');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { getToken: () => token, logout } },
        { provide: Router, useValue: { navigateByUrl } },
      ],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
  });

  afterEach(() => ctrl.verify());

  it('adds a bearer header when a token exists', () => {
    token = 'abc';
    http.get('/x').subscribe();
    const req = ctrl.expectOne('/x');
    expect(req.request.headers.get('Authorization')).toBe('Bearer abc');
    req.flush({});
  });

  it('sends no Authorization header without a token', () => {
    http.get('/x').subscribe();
    const req = ctrl.expectOne('/x');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({});
  });

  it('does not override an explicit Authorization header', () => {
    token = 'abc';
    http.get('/x', { headers: { Authorization: 'Basic zzz' } }).subscribe();
    const req = ctrl.expectOne('/x');
    expect(req.request.headers.get('Authorization')).toBe('Basic zzz');
    req.flush({});
  });

  it('logs out, redirects to /login and rethrows on 401 with a token', () => {
    token = 'abc';
    let status = 0;
    http.get('/x').subscribe({ error: e => (status = e.status) });
    ctrl.expectOne('/x').flush('no', { status: 401, statusText: 'Unauthorized' });
    expect(status).toBe(401);
    expect(logout).toHaveBeenCalled();
    expect(navigateByUrl).toHaveBeenCalledWith('/login');
  });

  it('does not log out on 401 when there was no token (e.g. bad login)', () => {
    let status = 0;
    http.get('/x').subscribe({ error: e => (status = e.status) });
    ctrl.expectOne('/x').flush('no', { status: 401, statusText: 'Unauthorized' });
    expect(status).toBe(401);
    expect(logout).not.toHaveBeenCalled();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('keeps the session on other errors (500)', () => {
    token = 'abc';
    http.get('/x').subscribe({ error: () => {} });
    ctrl.expectOne('/x').flush('boom', { status: 500, statusText: 'Server Error' });
    expect(logout).not.toHaveBeenCalled();
  });
});
