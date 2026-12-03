const { getDefaultConfig } = require('expo/metro-config');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const config = getDefaultConfig(__dirname);
// A new process must not serve cached bundles from an older English catalog.
const hash = createHash('sha256');
for (const file of ['iosEnglish.cjs', ...['core', 'accounts', 'device', 'pawch'].map(name => 'english/' + name + '.json')]) {
  hash.update(readFileSync(require.resolve('./plugins/' + file)));
}
config.cacheVersion = config.cacheVersion + ':' + hash.digest('hex');
module.exports = config;
