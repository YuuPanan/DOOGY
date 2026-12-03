const assert = require('node:assert/strict');
const test = require('node:test');
const { React, screenModule, render, change } = require('./helpers/render-screen.cjs');

const assets = { './assets': { Asset: () => null } };
const tagline = 'DOG WELLBEING, WITH A LITTLE WONDER';
const kicker = 'A LITTLE CLOSER, EVERY DAY';

test('iOS welcome keeps both actions without the decorative captions', async t => {
  for (const platform of ['ios', 'android', 'web']) {
    const { PawchWelcome } = screenModule('src/pawch/Welcome.tsx', {}, assets, platform);
    for (const authenticated of [false, true]) {
      const tree = await render(PawchWelcome, { authenticated, onRegister() {}, onLogin() {} });
      t.after(() => change(() => tree.unmount()));
      const page = JSON.stringify(tree.toJSON());
      assert.ok(page.includes('Meet your new everyday'));
      assert.ok(page.includes(authenticated ? 'Back to Today' : 'I already have an account'));
      for (const text of [tagline, kicker]) assert.equal(page.includes(text), platform !== 'ios');
    }
  }
});

test('an authenticated iOS demo hides the source notice on welcome and restores it on the next screen', async t => {
  const repository = { isDemoSignedIn: async () => true, ensureDemoPet: async () => {}, getSelectedPetId: async () => null };
  const { default: Entry } = screenModule('src/local/PreviewEntry.ios.tsx', null, {
    ...assets,
    'expo-constants': { expoConfig: { extra: { iosLocalValidation: true } } },
    './storage': { openLocalValidation: async () => repository },
    './demoApi': { DemoApi: class {} },
    '../state/AppContext': { Context: React.createContext(null) },
    '../lib/restoreIdentity': { readIdentity: async () => ({ profile: {}, families: { items: [] }, animals: { items: [] }, guide: {} }) },
  }, 'ios');
  const tree = await render(Entry, { Pages: props => React.createElement('DemoNavigation', props), Online: () => null });
  t.after(() => change(() => tree.unmount()));
  const hasNotice = () => tree.root.findAllByType('Text').some(node => /Baku/.test(String(node.props.children)));
  assert.equal(hasNotice(), true);
  const { onWelcomeChange } = tree.root.findByType('DemoNavigation').props;
  await change(() => onWelcomeChange(true));
  assert.equal(hasNotice(), false);
  await change(() => onWelcomeChange(false));
  assert.equal(hasNotice(), true);
});
