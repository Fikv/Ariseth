import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { loginGuard } from './login.guard';
import { AuthService } from './auth.service';

describe('loginGuard', () => {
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

  const run = () => TestBed.runInInjectionContext(() => loginGuard());

  it('lets anonymous users reach the login page', () => {
    expect(run()).toBeTrue();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('redirects logged-in users to /home', () => {
    loggedIn = true;
    expect(run()).toBeFalse();
    expect(navigate).toHaveBeenCalledOnceWith(['/home']);
  });
});
