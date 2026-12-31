const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { main: runBuild, FIREFOX_GECKO_SETTINGS } = require('../scripts/build.js');

test('Build script outputs clean Chrome and Firefox unpacked folders and POSIX .zip packages', () => {
  runBuild();
  const rootDir = path.resolve(__dirname, '..');
  const distDir = path.join(rootDir, 'dist');
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));

  const chromeManifest = JSON.parse(
    fs.readFileSync(path.join(distDir, 'chrome', 'manifest.json'), 'utf8')
  );
  const firefoxManifest = JSON.parse(
    fs.readFileSync(path.join(distDir, 'firefox', 'manifest.json'), 'utf8')
  );

  // Chrome manifest must NOT contain Firefox gecko settings
  assert.equal(chromeManifest.browser_specific_settings, undefined);
  assert.ok(
    chromeManifest.name.endsWith('for YouTube'),
    'Extension title should follow Google "<Brand> for YouTube" trademark guideline'
  );

  // Firefox manifest MUST contain gecko ID, strict_min_version 140.0, and data_collection_permissions
  assert.deepEqual(firefoxManifest.browser_specific_settings, FIREFOX_GECKO_SETTINGS);
  assert.deepEqual(
    firefoxManifest.browser_specific_settings.gecko.data_collection_permissions.required,
    ['none']
  );

  const chromeZip = path.join(distDir, `multiselect-next-chrome-v${pkg.version}.zip`);
  const firefoxZip = path.join(distDir, `multiselect-next-firefox-v${pkg.version}.zip`);
  assert.ok(fs.existsSync(chromeZip) && fs.statSync(chromeZip).size > 10000);
  assert.ok(fs.existsSync(firefoxZip) && fs.statSync(firefoxZip).size > 10000);
});
