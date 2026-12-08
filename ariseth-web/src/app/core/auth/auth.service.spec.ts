import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { AuthService } from './auth.service';
import { environment } from '../../environments/environment';

describe('AuthService', () => {
  let service: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    window.localStorage.removeItem('token');
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    window.localStorage.removeItem('token');
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('onLogin POSTs credentials to the login endpoint', () => {
    const creds = { email: 'a@b.c', password: 'pw' };
    let res: unknown;
    service.onLogin(creds).subscribe(r => (res = r));
    const req = http.expectOne(environment.apiUrl + environment.auth.login);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(creds);
    req.flush({ token: 'abc' });
    expect(res).toEqual({ token: 'abc' });
  });

  it('is logged out when no token is stored', () => {
    expect(service.getToken()).toBeNull();
    expect(service.isLoggedIn()).toBeFalse();
  });

  it('stores the token under the "token" key and reports logged in', () => {
    service.setToken('jwt-123');
    expect(window.localStorage.getItem('token')).toBe('jwt-123');
    expect(service.getToken()).toBe('jwt-123');
    expect(service.isLoggedIn()).toBeTrue();
  });

  it('logout removes the token', () => {
    service.setToken('jwt-123');
    service.logout();
    expect(service.getToken()).toBeNull();
    expect(service.isLoggedIn()).toBeFalse();
  });
});
