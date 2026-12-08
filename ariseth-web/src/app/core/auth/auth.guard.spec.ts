import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { authGuard } from './auth.guard';
import { AuthService } from './auth.service';

describe('authGuard', () => {
  let loggedIn: boolean;
  let navigate: jasmine.Spy;

  beforeEach(() => {
    loggedIn = false;
    navigate = jasmine.createSpy('navigate');
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { isLoggedIn: () => loggedIn } },
        { provide: Router, useValue: { navigate } },
      ],
    });
  });

  const run = () => TestBed.runInInjectionContext(() => authGuard());

  it('allows activation when logged in', () => {
    loggedIn = true;
    expect(run()).toBeTrue();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('blocks and redirects to /login when logged out', () => {
    expect(run()).toBeFalse();
    expect(navigate).toHaveBeenCalledOnceWith(['/login']);
  });
});
