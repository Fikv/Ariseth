// Standalone entry of the remote (only used by `ng serve` for a quick look).
// Inside Ariseth the host loads the exposed entries from remoteEntry.json instead.
import { initFederation } from '@angular-architects/native-federation';

initFederation()
  .catch((err) => console.error(err))
  .then(() => import('./bootstrap'))
  .catch((err) => console.error(err));
