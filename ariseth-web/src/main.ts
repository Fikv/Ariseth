// Browser entry. Native Federation (dynamic host): initFederation sets up the import map with the
// host's shared packages first, then the app bootstraps from ./bootstrap. Module remotes are not listed
// in the manifest. They come from GET /api/modules at runtime and load through REMOTE_LOADER
// (loadRemoteModule with an explicit remoteEntry URL).
// The server render (main.server.ts) bootstraps directly and never loads remotes.
import { initFederation } from '@angular-architects/native-federation';

initFederation('assets/federation.manifest.json')
  .catch((err) => console.error(err))
  .then(() => import('./bootstrap'))
  .catch((err) => console.error(err));
