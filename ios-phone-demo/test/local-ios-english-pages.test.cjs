const assert = require('node:assert/strict');
const test = require('node:test');
const { transformSync } = require('@babel/core');
const english = require('../plugins/iosEnglish.cjs');
const { connect } = require('./helpers/local-database.cjs');
const { React, screenModule, render, change } = require('./helpers/render-screen.cjs');

const transformed = new Map();
function iosSource(source, filename) {
  if (!transformed.has(filename)) transformed.set(filename, transformSync(source, {
    filename, babelrc: false, configFile: false, parserOpts: { plugins: ['jsx', 'typescript'] }, plugins: [english],
  }).code);
  return transformed.get(filename);
}
const recorder = { stop: async () => {} };
const mocks = {
  './assets': { Asset: props => React.createElement('StaticAsset', props) },
  'expo-audio': { RecordingPresets: { HIGH_QUALITY: {} }, useAudioRecorder: () => recorder,
    useAudioRecorderState: () => ({}), setAudioModeAsync: async () => {} },
  'expo-file-system': {},
};
function moduleFor(file, app = null, overrides) {
  return screenModule(file, app, { ...mocks, ...overrides }, 'ios', iosSource);
}
function copyFrom(node, output) {
  if (typeof node === 'string') { output.push(node); return; }
  if (!node) return;
  if (Array.isArray(node)) { node.forEach(child => copyFrom(child, output)); return; }
  const props = node.props;
  for (const value of [props.accessibilityLabel, props.accessibilityHint, props.accessibilityValue?.text,
    props.placeholder, node.type === 'TextInput' && props.value]) {
    if (typeof value === 'string') output.push(value);
  }
  node.children?.forEach(child => copyFrom(child, output));
}
function visibleCopy(tree) {
  const output = [];
  copyFrom(tree.toJSON(), output);
  return output;
}
function press(tree, label) {
  const button = tree.root.findAllByType('Pressable').find(node => node.props.accessibilityLabel === label);
  assert.ok(button, label);
  return change(() => button.props.onPress());
}
const navigation = { addListener: () => () => {}, setOptions() {}, canGoBack: () => true, isFocused: () => true };
const secondary = {
  AccountScreens: ['ProfileScreen', 'PetScreen', 'HouseholdScreen', 'ContactsScreen', 'NotificationsScreen', 'PrivacyScreen'],
  CareScreens: ['CareScreen', 'WellnessScreen', 'HealthScreen'],
  DeviceScreens: ['DevicesScreen', 'SafetyScreen', 'SupportScreen'],
  LearningScreens: ['LearningScreen', 'BehaviorScreen', 'AssistantScreen'],
  'PetPickerScreen.ios': ['PetPickerScreen'], SafetyHubScreen: ['SafetyHubScreen'],
};

test('English iOS text and accessibility labels on every Pawch route, secondary page and account entry', async t => {
  const db = connect();
  t.after(() => db.close());
  const network = t.mock.method(globalThis, 'fetch', () => { throw Error('Business network disabled'); });
  const { createLocalStorage, DEMO_ACCOUNT } = moduleFor('src/local/storage.ts');
  const repo = await createLocalStorage(db);
  await repo.ensureDemoPet();
  const { DemoApi } = moduleFor('src/local/demoApi.ts');
  const api = new DemoApi(repo);
  const { readIdentity } = moduleFor('src/lib/restoreIdentity.ts');
  const { profile, families, animals, guide } = await readIdentity(api);
  const app = { authenticated: true, isDemo: true, user: profile, api, pets: animals.items, pet: animals.items[0],
    households: families.items, household: families.items[0], onboarding: guide, region: 'cn',
    serverUrl: '', configurable: false, selectPet() {}, refreshIdentity: async () => {} };
  const { PawchRouter, screenIds } = moduleFor('src/pawch/Router.tsx', app);
  const untranslated = [];
  async function inspect(Component, props, name, check) {
    const tree = await render(Component, props);
    try {
      const copy = visibleCopy(tree);
      assert.ok(copy.length > 0, name);
      untranslated.push(...copy.filter(value => /\p{Script=Han}/u.test(value)).map(value => name + ': ' + value));
      if (name === 'ProfileScreen') {
        assert.ok(!copy.includes('My profile'));
        assert.ok(!copy.some(value => value.includes('Apple and Google sign-in')));
      }
      if (name === 'PetScreen') assert.ok(!copy.includes('A shared household profile with a history of your pet’s care.'));
      if (name === 'CareScreen') assert.ok(!copy.includes('A record of the care you’ve given.'));
      if (name === 'SafetyHubScreen') assert.ok(!copy.includes('Check the current status, then choose what to do'));
      if (check) await check(tree, copy);
    } finally { await change(() => tree.unmount()); }
  }
  assert.equal(screenIds.length, 65);
  for (const id of screenIds) {
    await inspect(PawchRouter, { screenId: id, navigation }, 'Pawch ' + id, (_, copy) => {
      if (id === '09') {
        assert.ok(copy.includes('Switch pet or account'));
        assert.ok(copy.includes('A day with Baku.'));
      }
      if (id === '01') assert.ok(!copy.includes('DOG WELLBEING, WITH A LITTLE WONDER'));
    });
  }
  for (const [file, names] of Object.entries(secondary)) {
    const screens = moduleFor('src/screens/' + file + '.tsx', app);
    for (const name of names) await inspect(screens[name], { navigation, route: { params: {} } }, name,
      name === 'PetPickerScreen' ? async (tree, copy) => {
        assert.ok(copy.includes('Pets & accounts'));
        await press(tree, 'Switch account');
        const confirm = visibleCopy(tree);
        untranslated.push(...confirm.filter(value => /\p{Script=Han}/u.test(value)).map(value => 'Confirm switch: ' + value));
        assert.ok(confirm.includes('Confirm account switch'));
      } : undefined);
  }
  app.authenticated = false;
  for (const id of ['02', '06']) await inspect(PawchRouter, { screenId: id, navigation }, 'Guest ' + id);
  const { default: Entry } = moduleFor('src/local/PreviewEntry.ios.tsx', app, {
    'expo-constants': { expoConfig: { extra: { iosLocalValidation: true } } },
    './DemoAppProvider.ios': { DemoAppProvider: () => null }, './storage': { DEMO_ACCOUNT, openLocalValidation: async () => repo },
  });
  await inspect(Entry, { Online: () => null, Pages: () => null }, 'Welcome', async (tree, copy) => {
    assert.ok(!copy.includes('DOG WELLBEING, WITH A LITTLE WONDER'));
    await press(tree, 'I already have an account');
    const picker = visibleCopy(tree);
    assert.ok(picker.includes('Choose an account'));
    assert.ok(picker.includes('Use another account'));
    assert.ok(picker.some(value => value.includes(DEMO_ACCOUNT.email)));
    untranslated.push(...picker.filter(value => /\p{Script=Han}/u.test(value)).map(value => 'Account chooser: ' + value));
  });
  assert.deepEqual(untranslated, []);
  assert.equal(network.mock.callCount(), 0);

  // These are user-entered SQLite values. The note intentionally matches a translatable UI label.
  const pet = await repo.createPet('青团'), note = '未知';
  await repo.saveCare(pet.id, { kind: 'care', text: note });
  const updated = await readIdentity(api);
  Object.assign(app, { authenticated: true, pets: updated.animals.items, pet: updated.animals.items.find(row => row.id === pet.id) });
  const today = await render(PawchRouter, { screenId: '09', navigation });
  try {
    const copy = visibleCopy(today);
    assert.ok(copy.includes('A day with 青团.'));
    assert.ok(copy.includes(note), 'The original journal entry is displayed verbatim');
    assert.ok((await repo.listHistory(pet.id)).items.some(row => row.text === note));
    assert.equal(network.mock.callCount(), 0);
  } finally { await change(() => today.unmount()); }
});
