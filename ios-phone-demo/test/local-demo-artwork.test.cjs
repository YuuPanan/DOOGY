const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { getConfig } = require('expo/config');
const { React, screenModule, render, change } = require('./helpers/render-screen.cjs');

const project = path.join(__dirname, '..');
test('the iOS demo renders every Pawch asset from SVG bytes in its launch manifest', async t => {
  const env = ['APP_VARIANT', 'DOOGY_IOS_LOCAL_VALIDATION'];
  const previous = env.map(name => process.env[name]);
  t.after(() => env.forEach((name, i) => {
    if (previous[i] === undefined) delete process.env[name]; else process.env[name] = previous[i];
  }));
  process.env.APP_VARIANT = 'preview';
  delete process.env.DOOGY_IOS_LOCAL_VALIDATION;
  const publicConfig = () => getConfig(project, { isPublicConfig: true }).exp;
  assert.equal(publicConfig().extra.demoArtwork, undefined);
  process.env.DOOGY_IOS_LOCAL_VALIDATION = '1';
  const expoConfig = publicConfig();
  const images = expoConfig.extra.demoArtwork, files = {}, modules = {};
  for (const folder of ['common', 'illustrations', 'demo']) {
    const directory = path.join(project, 'assets', 'pawch', folder);
    for (const file of readdirSync(directory).filter(name => name.endsWith('.svg'))) {
      files[path.basename(file, '.svg')] = readFileSync(path.join(directory, file));
      modules[`../../assets/pawch/${folder}/${file}`] = Object.keys(modules).length + 1;
    }
  }
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('offline image attempted a fetch'));
  const Context = React.createContext(null), platform = { OS: 'ios' };
  const { Asset, pawchAssets } = screenModule('src/pawch/assets.tsx', null, {
    ...modules, 'expo-constants': { expoConfig }, 'expo-image': { Image: 'ExpoImage' },
    'react-native': { Platform: platform, View: 'View' }, '../state/AppContext': { Context },
  });
  const keys = Object.keys(pawchAssets).sort();
  assert.deepEqual(Object.keys(images).sort(), keys);
  const Grid = ({ isDemo }) => React.createElement(Context.Provider, { value: { isDemo } },
    keys.map(name => React.createElement(Asset, { key: name, name })));
  const grid = await render(Grid, { isDemo: true });
  t.after(() => change(() => grid.unmount()));
  const rendered = grid.root.findAllByType('ExpoImage');
  assert.equal(rendered.length, keys.length);
  for (const image of rendered) {
    const key = image.props.accessibilityLabel, { uri } = image.props.source;
    assert.match(uri, /^data:image\/svg\+xml;base64,/);
    const bytes = Buffer.from(uri.split(',')[1], 'base64');
    assert.deepEqual(bytes, files[key]);
    assert.doesNotMatch(bytes.toString(), /(?:href\s*=\s*["']|url\(\s*["']?)(?:https?:|\/\/)/i);
  }
  for (const [OS, isDemo] of [['ios', false], ['android', true], ['web', false]]) {
    platform.OS = OS;
    await change(() => grid.update(React.createElement(Grid, { isDemo })));
    for (const image of grid.root.findAllByType('ExpoImage')) {
      assert.equal(image.props.source, pawchAssets[image.props.accessibilityLabel].source);
    }
  }
  assert.equal(fetch.mock.callCount(), 0);
});
