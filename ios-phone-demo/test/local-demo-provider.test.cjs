const test = require('node:test');
const assert = require('node:assert/strict');
const { React, screenModule, render, change } = require('./helpers/render-screen.cjs');
const { connect } = require('./helpers/local-database.cjs');
const { createLocalStorage, DEMO_ACCOUNT, DEMO_PET_ID } = require('../.test-dist/local/storage.js');

test('the shared app context restores the local identity and selected pet and signs out without a network or Keychain call', async t => {
  const database = connect();
  t.after(database.close);
  const repository = await createLocalStorage(database);
  const manual = await repository.createPet('阿福');
  await repository.setDemoSignedIn(true);
  const calls = [];
  const forbid = name => () => { calls.push(name); throw Error(name); };
  t.mock.method(globalThis, 'fetch', forbid('fetch'));
  const context = screenModule('src/state/AppContext.tsx', null, {
    '../lib/mobileApi': { MobileApi: forbid('online API') },
    'expo-secure-store': Object.fromEntries(['getItemAsync', 'setItemAsync', 'deleteItemAsync'].map(name => [name, forbid(name)])),
  });
  const { DemoAppProvider } = screenModule('src/local/DemoAppProvider.ios.tsx', null, {
    '../state/AppContext': context, './assets': { Asset: () => null },
  });
  let app, exits = 0, tree;
  function Child() { app = context.useApp(); return React.createElement('OriginalNavigator'); }
  const mount = () => render(DemoAppProvider, { repository, onExit: () => { exits++; }, children: React.createElement(Child) });
  try {
    tree = await mount();
    assert.equal(tree.root.findByType('OriginalNavigator').type, 'OriginalNavigator');
    assert.match(JSON.stringify(tree.toJSON()), /本机缓存/);
    assert.equal(app.isDemo, true);
    assert.equal(app.authenticated, true);
    assert.equal(app.user.id, DEMO_ACCOUNT.id);
    assert.equal(app.household.role, 'owner');
    assert.equal(app.onboarding.next_step, 'done');
    assert.equal(app.pet.id, manual.id);
    const api = app.api;
    await change(() => Promise.all([
      app.selectPetAndWait(DEMO_PET_ID),
      assert.rejects(app.selectPetAndWait('missing'), /FOREIGN KEY/),
    ]));
    assert.equal(await repository.getSelectedPetId(), DEMO_PET_ID);
    await change(async () => { app.selectPet('missing'); await repository.getSelectedPetId(); });
    assert.equal(app.pet.id, DEMO_PET_ID);
    assert.equal(app.api, api);
    await change(() => tree.unmount());
    tree = await mount();
    assert.equal(app.pet.id, DEMO_PET_ID);
    assert.equal(app.pets.length, 2);
    await change(async () => {
      await app.api.patch('/auth/me', { display_name: '本机主人', expected_version: 0 });
      await app.refreshIdentity();
    });
    assert.equal(app.user.display_name, '本机主人');
    assert.equal(app.user.id, DEMO_ACCOUNT.id);
    const stale = app.api;
    await change(() => app.signOut());
    assert.equal(exits, 1);
    assert.equal(await repository.isDemoSignedIn(), false);
    await assert.rejects(stale.get('/auth/me'), { code: 'SESSION_CHANGED' });
    assert.equal((await repository.listPets()).length, 2);
    assert.deepEqual(calls, []);
  } finally { if (tree) await change(() => tree.unmount()); }
});

test('local API handles versioned writes on SQLite and every unsupported transport path fails locally', async t => {
  const database = connect();
  t.after(database.close);
  const repo = await createLocalStorage(database);
  await repo.ensureDemoPet();
  const { DemoApi } = screenModule('src/local/demoApi.ts', {});
  const api = new DemoApi(repo);
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('business transport called'));
  const initial = await api.get('/api/v1/auth/me');
  const writes = await Promise.allSettled(['first', 'second'].map(display_name => api.patch('/auth/me', {
    display_name, id: 'someone-else', email: 'someone-else@example.test', expected_version: initial.profile_version,
  })));
  assert.equal(writes.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(writes.find(result => result.status === 'rejected').reason.code, 'VERSION_CONFLICT');
  const profile = await new DemoApi(repo).get('/auth/me');
  assert.equal(profile.profile_version, initial.profile_version + 1);
  assert.equal(profile.id, DEMO_ACCOUNT.id);
  assert.equal(profile.email, DEMO_ACCOUNT.email);
  const devices = await api.get('/devices?limit=20');
  const overview = await api.get(`/pets/${DEMO_PET_ID}/overview`);
  const operations = await api.get(`/households/${overview.pet.household_id}/operations?hours=24`);
  assert.equal(devices.items[0].id, overview.device.id);
  assert.equal(devices.items[0].last_seen_at, overview.device.last_seen_at);
  assert.equal(operations.totals.online, 0);
  assert.equal(operations.devices[0].device_id, overview.device.id);
  await api.patch('/notification-preferences', { geofence: false });
  assert.deepEqual(await new DemoApi(repo).get('/notification-preferences'), { geofence: false, offline: true, battery: true, location: true });
  const unsupported = { code: 'LOCAL_DEMO_UNAVAILABLE' };
  await assert.rejects(api.get('https://service.example/private'), unsupported);
  await assert.rejects(api.post('/auth/login', { password: 'unused' }), unsupported);
  await assert.rejects(api.request('/auth/me', { responseType: 'response' }), unsupported);
  await assert.rejects(api.upload('/media', { uri: 'https://service.example/image', name: 'image' }), unsupported);
  await assert.rejects(api.download('/media/file', 'file'), unsupported);
  await assert.rejects(api.exportAccount(), unsupported);
  assert.throws(() => api.url('/media/file'), unsupported);
  assert.equal(await api.restore(), false);
  await api.logout();
  assert.equal(fetch.mock.callCount(), 0);
});
