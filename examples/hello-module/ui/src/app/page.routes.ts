import { Routes } from '@angular/router';
import { HelloPageComponent } from './hello-page.component';

/**
 * Exposed as './Page' (slot `page`). The host mounts these routes under /m/hello,
 * so '' is /m/hello and any further sub-route here would be /m/hello/<path>.
 * Both the routes (named + default) and the component are exported so the host can use
 * either loadChildren or loadComponent.
 */
export const routes: Routes = [
  { path: '', component: HelloPageComponent },
  { path: '**', redirectTo: '' },
];

export { HelloPageComponent };
export default routes;
