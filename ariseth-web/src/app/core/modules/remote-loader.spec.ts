import { TestBed } from '@angular/core/testing';

import { FederationRemoteLoader, REMOTE_LOADER } from './remote-loader';

describe('REMOTE_LOADER', () => {
  it('is bound to the Native Federation loader by default', () => {
    TestBed.configureTestingModule({});
    expect(TestBed.inject(REMOTE_LOADER)).toBeInstanceOf(FederationRemoteLoader);
  });
});
