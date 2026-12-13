import { ApplicationConfig } from '@angular/core';
import { provideRouter } from '@angular/router';

import { routes } from './app.routes';
import { provideClientHydration } from '@angular/platform-browser';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { authInterceptor } from './core/auth/auth.interceptor';
import { ARISETH_HOST } from '@ariseth/sdk';
import { ArisethHostService } from './core/modules/ariseth-host.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
    provideClientHydration(),
    // Host side of @ariseth/sdk for module pages and slots.
    { provide: ARISETH_HOST, useExisting: ArisethHostService }
  ]
};

