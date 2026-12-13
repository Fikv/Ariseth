// Native Federation REMOTE config for the hello module.
// Tracked despite the root '*.js' ignore rule: see ./.gitignore.
//
// Exposed entries must match module.yaml `slots[].exposed`.
// Angular core/common/router and both Ariseth libraries are shared as strict singletons, so the
// remote runs on the host's instances (one injector tree, one SDK context). That only works when
// the versions here equal the host's (ariseth-web/package-lock.json and ariseth-web/dist/*).
const { withNativeFederation, shareAll } = require('@angular-architects/native-federation/config');

const singleton = { singleton: true, strictVersion: true, requiredVersion: 'auto' };

module.exports = withNativeFederation({
  name: 'hello',

  exposes: {
    './Page': './src/app/page.routes.ts',
    './DashboardCard': './src/app/dashboard-card.component.ts',
    './DayContext': './src/app/day-context.component.ts',
  },

  shared: {
    ...shareAll(singleton),
    '@angular/core': singleton,
    '@angular/common': singleton,
    '@angular/router': singleton,
    '@ariseth/ui': singleton,
    '@ariseth/sdk': singleton,
  },

  skip: [
    'rxjs/ajax',
    'rxjs/fetch',
    'rxjs/testing',
    'rxjs/webSocket',
    'es-module-shims',
    'zone.js',
  ],
});
