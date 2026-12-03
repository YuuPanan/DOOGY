const test = require('node:test');
const assert = require('node:assert/strict');
const { connect } = require('./helpers/local-database.cjs');
const { React, screenModule, render, change } = require('./helpers/render-screen.cjs');
const { createLocalStorage } = require('../.test-dist/local/storage.js');

const nativeViews = {
  './assets': { Asset: props => React.createElement('StaticAsset', props) },
  '../ui/MediaCapture': { MediaCapture: props => React.createElement('MediaCapture', props) },
};

test('the original Pawch router renders its pages with a SQLite demo session and no business network', async t => {
  const db = connect();
  t.after(() => db.close());
  const repository = await createLocalStorage(db);
  const previousFetch = global.fetch;
  let networkCalls = 0;
  global.fetch = () => { networkCalls++; throw Error('Business network disabled'); };
  t.after(() => { global.fetch = previousFetch; });

  await repository.ensureDemoPet();
  const { DemoApi } = screenModule('src/local/demoApi.ts', null);
  const api = new DemoApi(repository);
  const { readIdentity } = screenModule('src/lib/restoreIdentity.ts', null);
  const { profile, families, animals, guide } = await readIdentity(api);
  const pet = animals.items.find(p => p.id === 'local-demo-baku');
  assert.ok(pet);
  const state = {
    authenticated: true, api, user: profile, households: families.items, household: families.items[0],
    pets: animals.items, pet, onboarding: guide, region: 'cn', serverUrl: '', configurable: false,
    selectPet() {}, refreshIdentity: async () => {},
  };
  const { PawchRouter, screenIds } = screenModule('src/pawch/Router.tsx', state, nativeViews);
  const navigation = { addListener: () => () => {}, canGoBack: () => true };
  const errors = [];
  const get = api.get.bind(api);
  let currentPage;
  api.get = async path => {
    try { return await get(path); }
    catch (error) { errors.push([currentPage, path, error.message]); throw error; }
  };
  for (const id of screenIds) {
    currentPage = id;
    const tree = await render(PawchRouter, { screenId: id, navigation });
    try {
      assert.ok(tree.root.findAllByType('Text').length > 0, 'Empty page ' + id);
      if (id === '09') assert.ok(JSON.stringify(tree.toJSON()).includes(pet.name));
    } finally { await change(() => tree.unmount()); }
  }
  const secondaryPages = {
    AccountScreens: ['ProfileScreen', 'PetScreen', 'HouseholdScreen', 'ContactsScreen', 'NotificationsScreen', 'PrivacyScreen'],
    CareScreens: ['CareScreen', 'WellnessScreen', 'HealthScreen'],
    DeviceScreens: ['DevicesScreen', 'SafetyScreen', 'SupportScreen'],
    LearningScreens: ['LearningScreen', 'BehaviorScreen', 'AssistantScreen'],
    PetPickerScreen: ['PetPickerScreen'],
    SafetyHubScreen: ['SafetyHubScreen'],
  };
  for (const [file, names] of Object.entries(secondaryPages)) {
    const components = screenModule('src/screens/' + file + '.tsx', state, nativeViews);
    for (const name of names) {
      currentPage = name;
      const tree = await render(components[name], { navigation, route: { params: {} } });
      try { assert.ok(tree.root.findAllByType('Text').length > 0, name); }
      finally { await change(() => tree.unmount()); }
    }
  }
  assert.deepEqual(errors, []);
  assert.equal(networkCalls, 0);
});

test('the original Today and care journal display and update the previously selected pet offline', async t => {
  const db = connect();
  t.after(() => db.close());
  const repository = await createLocalStorage(db);
  const original = await repository.createPet('豆豆');
  await repository.saveCare(original.id, { kind: 'weight', weightKg: 8.4, text: '原手机记录' });
  await repository.ensureDemoPet();
  assert.equal(await repository.getSelectedPetId(), original.id);
  const { DemoApi } = screenModule('src/local/demoApi.ts', null);
  const api = new DemoApi(repository);
  const { readIdentity } = screenModule('src/lib/restoreIdentity.ts', null);
  const { profile, families, animals } = await readIdentity(api);
  const pet = animals.items.find(row => row.id === original.id);
  const state = { authenticated: true, isDemo: true, api, user: profile, households: families.items,
    household: families.items[0], pets: animals.items, pet, selectPet() {}, refreshIdentity: async () => {} };
  const navigation = { addListener: () => () => {}, navigate() {} };
  const { PawchRouter } = screenModule('src/pawch/Router.tsx', state, nativeViews);
  const today = await render(PawchRouter, { screenId: '09', navigation });
  try {
    assert.match(JSON.stringify(today.toJSON()), /豆豆/);
    assert.equal(pet.weight_kg, 8.4);
  } finally { await change(() => today.unmount()); }
  const care = await render(PawchRouter, { screenId: '26', navigation });
  const press = title => change(() => care.root.findAllByType('Pressable').find(node => node.props.accessibilityLabel === title).props.onPress());
  try {
    await press('Log a care note');
    await change(() => care.root.findByProps({ accessibilityLabel: 'Care note' }).props.onChangeText('原照护页断网保存'));
    await press('Save care note');
    assert.match(JSON.stringify(care.toJSON()), /已保存，并从此设备的演示账号缓存重新读取/);
    const items = (await repository.listHistory(original.id)).items;
    assert.ok(items.some(row => row.text === '原手机记录'));
    assert.ok(items.some(row => row.text === '原照护页断网保存'));
    const samplePet = animals.items.find(row => row.id === 'local-demo-baku');
    assert.ok(!(await repository.listHistory(samplePet.id)).items.some(row => row.text === '原照护页断网保存'));
  } finally { await change(() => care.unmount()); }
});
