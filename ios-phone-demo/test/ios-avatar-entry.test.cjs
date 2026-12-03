const assert = require('node:assert/strict');
const test = require('node:test');
const { transformSync } = require('@babel/core');
const english = require('../plugins/iosEnglish.cjs');
const { React, screenModule, render, change } = require('./helpers/render-screen.cjs');

const app = { authenticated: false, api: { baseUrl: '' }, households: [], serverUrl: '', region: 'cn' };
const assets = { './assets': { Asset: props => React.createElement('StaticAsset', props) } };
function load(file, overrides) {
  return screenModule(file, app, { ...assets, ...overrides }, 'ios', (source, filename) =>
    transformSync(source, { filename, configFile: false, babelrc: false,
      parserOpts: { plugins: ['jsx', 'typescript'] }, plugins: [english] }).code);
}
function avatarImages(tree) {
  return tree.root.findAllByType('StaticAsset').filter(node => node.props.name === 'baku-avatar');
}
async function tapAvatar(tree, expectedAction) {
  assert.equal(avatarImages(tree).length, 1, 'Guest header displays the Baku avatar');
  const button = tree.root.findAllByType('Pressable').find(node =>
    node.findAllByType('StaticAsset').some(image => image.props.name === 'baku-avatar'));
  assert.ok(button, 'The visible Baku avatar must be inside a touch target');
  assert.equal(button.props.accessibilityRole, 'button');
  assert.equal(button.props.accessibilityLabel, expectedAction);
  await change(() => button.props.onPress());
}

test('tapping the preview welcome avatar opens the account chooser again after returning', async t => {
  const { default: Entry } = load('src/local/PreviewEntry.ios.tsx', {
    'expo-constants': { expoConfig: { extra: { iosLocalValidation: true } } },
    './storage': { DEMO_ACCOUNT: { name: 'Pawch demo account', email: 'demo@pawch.example' },
      openLocalValidation: async () => ({ isDemoSignedIn: async () => false }) },
    './DemoAppProvider.ios': { DemoAppProvider: () => null },
  });
  const tree = await render(Entry, { Online: () => null, Pages: () => null });
  t.after(() => change(() => tree.unmount()));
  for (let i = 0; i < 2; i++) {
    await tapAvatar(tree, 'Choose an account');
    assert.equal(tree.root.findAllByType('Pressable').some(n => n.props.accessibilityLabel === 'Use another account'), true);
    const back = tree.root.findAllByType('Pressable').find(n => n.props.accessibilityLabel === 'Back');
    assert.ok(back);
    await change(() => back.props.onPress());
  }
});

test('the guest avatar opens the appropriate account or sign-in screen', async t => {
  const { PawchOnboardingScreen } = load('src/pawch/OnboardingFlow.tsx');
  for (const screenId of ['01', '02', '06']) {
    for (const preview of [true, false]) {
      const events = [];
      const tree = await render(PawchOnboardingScreen, { screenId,
        navigation: { push: (route, params) => events.push([route, params]), canGoBack: () => false },
        onSwitchUser: preview ? () => events.push('accounts') : undefined });
      t.after(() => change(() => tree.unmount()));
      if (!preview && screenId === '06') {
        assert.equal(avatarImages(tree).length, 0, 'There is no inactive avatar on sign-in');
        continue;
      }
      await tapAvatar(tree, preview ? 'Choose an account' : 'Sign in');
      assert.deepEqual(events, preview ? ['accounts'] : [['Pawch', { screenId: '06' }]]);
    }
  }
});
