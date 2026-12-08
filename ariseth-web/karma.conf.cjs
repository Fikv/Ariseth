// Karma configuration (Jasmine + coverage). Headless CI: `npm run test:ci`.
// Fall back to a local Playwright Chromium when CHROME_BIN is not set.
if (!process.env.CHROME_BIN) {
  const fs = require('fs');
  const root = require('path').join(require('os').homedir(), '.cache/ms-playwright');
  try {
    const dirs = fs.readdirSync(root).filter(d => /^chromium-\d+$/.test(d)).sort().reverse();
    for (const d of dirs) {
      const bin = require('path').join(root, d, 'chrome-linux64/chrome');
      if (fs.existsSync(bin)) { process.env.CHROME_BIN = bin; break; }
    }
  } catch (e) { /* no playwright cache */ }
}

module.exports = function (config) {
  config.set({
    basePath: '',
    frameworks: ['jasmine', '@angular-devkit/build-angular'],
    plugins: [
      require('karma-jasmine'),
      require('karma-chrome-launcher'),
      require('karma-jasmine-html-reporter'),
      require('karma-coverage'),
      require('@angular-devkit/build-angular/plugins/karma'),
    ],
    client: {
      jasmine: { random: true },
      clearContext: false,
    },
    jasmineHtmlReporter: { suppressAll: true },
    coverageReporter: {
      dir: require('path').join(__dirname, './coverage/ariseth-web'),
      subdir: '.',
      reporters: [{ type: 'html' }, { type: 'text-summary' }, { type: 'lcovonly' }],
    },
    reporters: ['dots', 'kjhtml'],
    browsers: ['Chrome'],
    customLaunchers: {
      ChromeHeadlessNoSandbox: {
        base: 'ChromeHeadless',
        flags: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'],
      },
    },
    browserNoActivityTimeout: 120000,
    browserDisconnectTimeout: 30000,
    browserDisconnectTolerance: 2,
    restartOnFileChange: true,
  });
};
