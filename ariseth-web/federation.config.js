// Native Federation HOST config for ariseth-web (dynamic host).
// Tracked despite the root '*.js' ignore rule: see ./.gitignore.
//
// The host exposes nothing. It only builds its shared packages as separate bundles and publishes them
// through the import map, so module remotes (examples/hello-module/ui and third-party modules) reuse
// the host's instances instead of bundling their own copies.
//
// Angular core/common/router and both Ariseth author libraries are strict singletons: a remote gets
// the host's Angular runtime, root injector and @ariseth/sdk context. @ariseth/ui and @ariseth/sdk are
// tsconfig path mappings (projects/ariseth-*/src/public-api.ts), shared via `sharedMappings`.
//
// The list is explicit instead of shareAll(): the host's package.json also holds node-only (express)
// and large app-only (mermaid, highlight.js, markdown-it) packages that must not become shared bundles.
const { withNativeFederation, share } = require('@angular-architects/native-federation/config');

const singleton = { singleton: true, strictVersion: true, requiredVersion: 'auto' };

module.exports = withNativeFederation({
  name: 'ariseth-web',

  shared: share({
    '@angular/core': singleton,
    '@angular/common': singleton,
    '@angular/router': singleton,
    '@angular/platform-browser': singleton,
    '@angular/forms': singleton,
    '@angular/animations': singleton,
    'rxjs': singleton,
    'tslib': singleton,
  }),

  sharedMappings: ['@ariseth/ui', '@ariseth/sdk'],

  skip: [
    'rxjs/ajax',
    'rxjs/fetch',
    'rxjs/testing',
    'rxjs/webSocket',
  ],
});
