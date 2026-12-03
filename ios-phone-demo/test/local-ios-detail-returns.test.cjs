const assert = require('node:assert/strict');
const { test } = require('node:test');
const { CommonActions, StackActions, StackRouter } = require('@react-navigation/routers');
const { screenModule, render, change } = require('./helpers/render-screen.cjs');

function stack() {
  const router = StackRouter({ initialRouteName: 'Main' });
  const config = { routeNames: ['Main', 'Pawch'], routeParamList: {}, routeGetIdList: {} };
  let state = router.getInitialState(config);
  const listeners = new Map();
  const dispatch = action => {
    const next = router.getStateForAction(state, action, config);
    assert.ok(next, action.type);
    state = next;
    listeners.get(state.routes[state.index].key)?.();
  };
  const navigation = {
    getState: () => state, goBack: () => dispatch(CommonActions.goBack()),
    push: (...args) => dispatch(StackActions.push(...args)), pop: count => dispatch(StackActions.pop(count)),
    replace: (...args) => dispatch(StackActions.replace(...args)),
    addListener(event, listener) {
      if (event !== 'focus') return;
      const key = state.routes[state.index].key;
      listeners.set(key, listener);
      return () => listeners.delete(key);
    },
  };
  return { navigation, current: () => state.routes[state.index], ids: () => state.routes.map(route => route.params?.screenId ?? route.name),
    open: (screenId, params) => navigation.push('Pawch', { ...params, screenId }) };
}

function session(platform = 'ios') {
  const pet = { id: 'p', name: 'Baku', household_id: 'h' }, household = { id: 'h', role: 'owner' };
  let device = null, record;
  const api = {
    baseUrl: 'local', async get(path) {
      if (path === '/auth/onboarding') return { pet_id: pet.id };
      if (path === '/pets/p/overview') return { device };
      if (path === '/care-records/n') return record;
      return { items: [] };
    },
    async post(path, body) {
      if (path === '/devices/claim') device = { serial_no: 'new-collar' };
      else if (path === '/care-records') record = { ...body, id: 'n' };
      else assert.fail(path);
      return record;
    },
  };
  const app = { api, authenticated: true, pet, pets: [pet], household, households: [household], user: { id: 'u' }, refreshIdentity: async () => {} };
  const assets = { './assets': { Asset: () => null } };
  return {
    onboarding: screenModule('src/pawch/OnboardingFlow.tsx', app, assets, platform).PawchOnboardingScreen,
    care: screenModule('src/pawch/CareFlow.tsx', app, assets, platform).PawchCareScreen,
  };
}

async function mount(t, component, history) {
  const route = history.current();
  const tree = await render(component, { navigation: history.navigation, route, screenId: route.params.screenId });
  t.after(() => change(() => tree.unmount()));
  return {
    text: () => JSON.stringify(tree.toJSON()),
    press: label => {
      const button = tree.root.findAllByType('Pressable').find(item => item.props.accessibilityLabel === label);
      assert.ok(button && !button.props.disabled, label);
      return change(() => button.props.onPress());
    },
    edit: (label, value) => change(() => tree.root.findByProps({ accessibilityLabel: label }).props.onChangeText(value)),
  };
}

test('iOS collar cancel and successful claim return to the mounted settings page', async t => {
  for (const claim of [false, true]) {
    const history = stack(), pages = session();
    history.open('08');
    const settingsKey = history.current().key, settings = await mount(t, pages.onboarding, history);
    await settings.press('Bind a pre-provisioned collar');
    const binding = await mount(t, pages.onboarding, history);
    if (claim) {
      await binding.edit('Device ID', 'device');
      await binding.edit('Short-lived claim code', 'code');
      await binding.press('Bind this collar');
      assert.match(settings.text(), /new-collar/);
    } else await binding.press('Back to collar settings');
    assert.equal(history.current().key, settingsKey);
    history.navigation.goBack();
    assert.deepEqual(history.ids(), ['Main']);
  }
});

test('iOS care guidance preserves the original care form, then a saved note returns to its profile', async t => {
  const history = stack(), pages = session();
  history.open('07');
  const profileKey = history.current().key;
  history.open('26', { returnTo: '07' });
  const careKey = history.current().key, journal = await mount(t, pages.care, history);
  await journal.press('Log a care note');
  await journal.edit('Care note', 'Rested well');
  await journal.press('Read vet guidance');
  await (await mount(t, pages.care, history)).press('Back to care checklist');
  assert.equal(history.current().key, careKey);
  await journal.press('Save care note');
  await journal.press('Return to pet profile');
  assert.equal(history.current().key, profileKey);
  history.navigation.goBack();
  assert.deepEqual(history.ids(), ['Main']);
});

test('direct iOS binding replaces its detail on return and Android keeps its push behavior', async t => {
  for (const platform of ['ios', 'android']) {
    const history = stack();
    history.open('04', { from: '08', petId: 'p' });
    await (await mount(t, session(platform).onboarding, history)).press('Back to collar settings');
    assert.deepEqual(history.ids(), platform === 'ios' ? ['Main', '08'] : ['Main', '04', '08']);
  }
});

test('dated returns reuse only the matching historical or implicit current-day page', () => {
  const { returnToPage } = screenModule('src/pawch/returnToPage.ts', {}, { './assets': { Asset: () => null } }, 'ios');
  const history = stack(), today = { date: '2026-12-03' }, yesterday = { date: '2026-12-02' };
  history.open('15');
  const todayKey = history.current().key;
  history.open('15', yesterday);
  history.open('15b', today);
  returnToPage(history.navigation, '15', today, today);
  assert.equal(history.current().key, todayKey);
  history.open('15b', yesterday);
  returnToPage(history.navigation, '15', yesterday, today);
  assert.deepEqual(history.current().params, { screenId: '15', ...yesterday });
  assert.deepEqual(history.ids(), ['Main', '15', '15']);
});
