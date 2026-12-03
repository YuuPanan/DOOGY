const test = require('node:test');
const assert = require('node:assert/strict');
const { React, screenModule, render, change } = require('./helpers/render-screen.cjs');

const choose = async (tree, label) => {
  const button = tree.root.findAllByType('Pressable').find(item => item.props.accessibilityLabel === label);
  assert.ok(button, label);
  await change(() => button.props.onPress());
};
const mockAssets = { Asset: props => React.createElement('PawchAsset', props) };

test('iOS demo account restores its cache offline and leaves ordinary sign-in available', async () => {
  let onlineMounts = 0, signedIn = false, failNextOpen = false;
  const repository = {
    isDemoSignedIn: async () => signedIn,
    setDemoSignedIn: async value => { signedIn = value; },
  };
  const { default: Entry } = screenModule('src/local/PreviewEntry.ios.tsx', () => {
    throw Error('Welcome and local use no online context.');
  }, {
    './assets': mockAssets,
    'expo-constants': { expoConfig: { extra: { iosLocalValidation: true } } },
    './storage': {
      DEMO_ACCOUNT: { name: 'Pawch 演示账号', email: 'demo@pawch.example' },
      openLocalValidation: async () => {
        if (failNextOpen) { failNextOpen = false; throw Error('SQLite unavailable'); }
        return repository;
      },
    },
    './DemoAppProvider.ios': { DemoAppProvider: props => {
      assert.equal(props.repository, repository);
      return React.createElement('DemoSession', { signOut: async () => {
        await repository.setDemoSignedIn(false);
        props.onExit();
      } }, props.children);
    } },
  });
  const Pages = () => React.createElement('PawchNavigator');
  const Online = props => { onlineMounts++; return React.createElement('Online', props); };
  const originalFetch = global.fetch;
  let requests = 0, tree;
  global.fetch = () => { requests++; throw Error('Network disabled for this test.'); };
  try {
    tree = await render(Entry, { Online, Pages });
    assert.match(JSON.stringify(tree.toJSON()), /Life is better/);
    assert.doesNotMatch(JSON.stringify(tree.toJSON()), /本地验证|演示账号/);
    await choose(tree, 'I already have an account');
    failNextOpen = true;
    await choose(tree, 'Pawch 演示账号');
    assert.match(JSON.stringify(tree.toJSON()), /SQLite unavailable/);
    assert.equal(signedIn, false);
    await choose(tree, 'Pawch 演示账号');
    assert.equal(signedIn, true);
    await change(() => tree.unmount());
    tree = await render(Entry, { Online, Pages });
    assert.equal(tree.root.findByType('DemoSession').findAllByType('PawchNavigator').length, 1);
    assert.equal(requests, 0);
    assert.equal(onlineMounts, 0);
    await change(() => tree.root.findByType('DemoSession').props.signOut());
    assert.equal(signedIn, false);
    assert.match(JSON.stringify(tree.toJSON()), /选择账号/);
    await change(() => tree.unmount());
    tree = await render(Entry, { Online, Pages });
    await choose(tree, 'I already have an account');
    await choose(tree, '使用其他账号');
    const online = tree.root.findByType('Online');
    assert.equal(online.props.guestScreen, '06');
    assert.equal(onlineMounts, 1);
    await change(() => online.props.onSwitchUser());
    assert.match(JSON.stringify(tree.toJSON()), /Pawch 演示账号/);
    assert.equal(tree.root.findAllByType('Online').length, 0);
    await choose(tree, '使用其他账号');
    await change(() => tree.root.findByType('Online').props.onLeaveOnline());
    await choose(tree, 'Meet your new everyday');
    assert.equal(tree.root.findByType('Online').props.guestScreen, '02');
    assert.equal(signedIn, false);
  } finally {
    if (tree) await change(() => tree.unmount());
    global.fetch = originalFetch;
  }
});

test('production and ordinary iOS preview keep their online entry and identity', async () => {
  const { default: Entry } = screenModule('src/local/PreviewEntry.ios.tsx', {}, {
    './assets': mockAssets,
    'expo-constants': { expoConfig: { extra: { iosLocalValidation: false } } },
    './storage': { openLocalValidation: () => assert.fail('Ordinary iOS must not open SQLite') },
    './DemoAppProvider.ios': { DemoAppProvider: () => assert.fail('Ordinary iOS must not mount the demo provider') },
  });
  const tree = await render(Entry, { Online: props => React.createElement('Online', props) });
  assert.equal(tree.root.findByType('Online').props.guestScreen, undefined);
  assert.equal(tree.root.findByType('Online').props.onSwitchUser, undefined);
  await change(() => tree.unmount());

  const { default: config } = screenModule('app.config.ts', {});
  const keys = ['APP_VARIANT', 'DOOGY_IOS_LOCAL_VALIDATION', 'EXPO_PUBLIC_ALLOW_LOCAL_HTTP',
    'EXPO_PUBLIC_CN_API_URL', 'EXPO_PUBLIC_GLOBAL_API_URL', 'EXPO_PUBLIC_API_URL'];
  const original = keys.map(key => process.env[key]);
  try {
    keys.forEach(key => delete process.env[key]);
    process.env.DOOGY_IOS_LOCAL_VALIDATION = '1';
    assert.equal(config({ config: {} }).extra.iosLocalValidation, false);
    assert.equal(config({ config: {} }).ios.bundleIdentifier, 'com.doogy.mobile');
    process.env.APP_VARIANT = 'preview';
    const local = config({ config: {} });
    assert.equal(local.extra.iosLocalValidation, true);
    assert.equal(local.ios.bundleIdentifier, 'com.doogy.mobile.localvalidation');
    assert.equal(local.ios.buildNumber, '2');
    assert.equal(local.android.package, 'com.doogy.mobile.preview');
    delete process.env.DOOGY_IOS_LOCAL_VALIDATION;
    assert.equal(config({ config: {} }).extra.iosLocalValidation, false);
    assert.equal(config({ config: {} }).ios.bundleIdentifier, 'com.doogy.mobile.preview');
  } finally {
    keys.forEach((key, index) => {
      if (original[index] === undefined) delete process.env[key];
      else process.env[key] = original[index];
    });
  }
});
