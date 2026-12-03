const assert = require('node:assert/strict');
const test = require('node:test');
const { CommonActions, StackActions, StackRouter, TabRouter } = require('@react-navigation/routers');
const { screenModule, render, change } = require('./helpers/render-screen.cjs');

const pet = { id: 'baku', name: 'Baku', household_id: 'family' };
const app = { authenticated: true, pet, pets: [pet], households: [{ id: 'family', role: 'owner' }],
  user: { id: 'owner' }, api: { baseUrl: '', get: async () => ({}) }, region: 'cn', serverUrl: '' };
const views = { './assets': { Asset: () => null }, '../ui/MediaCapture': { MediaCapture: () => null } };
const load = (file, platform = 'ios') => screenModule(file, app, views, platform);
const stackConfig = { routeNames: ['Main', 'Pawch', 'PetPicker'], routeParamList: {}, routeGetIdList: {} };

function stackNavigator() {
  const router = StackRouter({ initialRouteName: 'Main' });
  let state = router.getInitialState(stackConfig);
  const apply = action => {
    const next = router.getStateForAction(state, action, stackConfig);
    assert.ok(next, action.type);
    state = router.getRehydratedState(next, stackConfig);
  };
  return { getState: () => state, canGoBack: () => state.index > 0,
    navigate: (...args) => apply(CommonActions.navigate(...args)), reset: value => apply(CommonActions.reset(value)),
    popTo: (...args) => apply(StackActions.popTo(...args)), push: (...args) => apply(StackActions.push(...args)),
    goBack: () => apply(CommonActions.goBack()), routes: () => state.routes.map(route => route.params?.screenId ?? route.name) };
}
async function press(tree, label) {
  const button = tree.root.findAllByType('Pressable').find(node => node.props.accessibilityLabel === label);
  assert.ok(button, label);
  await change(() => button.props.onPress());
}

test('Baku Today opens the picker or authenticated welcome; both home buttons return to a single Main', async t => {
  const nav = stackNavigator();
  const { PawchWellbeingScreen } = load('src/pawch/WellbeingFlow.tsx');
  const { PawchOnboardingScreen } = load('src/pawch/OnboardingFlow.tsx');
  const today = await render(PawchWellbeingScreen, { screenId: '09', navigation: nav });
  const welcome = await render(PawchOnboardingScreen, { screenId: '01', navigation: nav });
  t.after(() => change(() => { today.unmount(); welcome.unmount(); }));
  assert.match(JSON.stringify(today.toJSON()), /A day with Baku/);
  await press(today, '切换宠物或账号');
  assert.deepEqual(nav.routes(), ['Main', 'PetPicker']);
  nav.goBack();
  for (const homeButton of ['Pawch home', 'Back to Today']) {
    await press(today, '返回欢迎页');
    await press(today, '返回欢迎页');
    assert.deepEqual(nav.routes(), ['Main', '01']);
    await press(welcome, '切换宠物或账号');
    assert.deepEqual(nav.routes(), ['Main', '01', 'PetPicker']);
    nav.goBack();
    await press(welcome, homeButton);
    assert.deepEqual(nav.routes(), ['Main']);
    assert.equal(nav.getState().routes[0].params.screen, 'HomeTab');
  }
});

test('Pawch detail Back restores its source, bare tab links reuse Main, contextual Ask links preserve lesson arguments', async t => {
  const nav = stackNavigator(), { Page, go } = load('src/pawch/ui.tsx');
  const detail = await render(Page, { screenId: '10', navigation: nav });
  t.after(() => change(() => detail.unmount()));
  go(nav, '10');
  go(nav, '51', { lessonId: 'lesson-42', lessonVersion: 3 });
  assert.deepEqual(nav.getState().routes[2].params, { screenId: '51', lessonId: 'lesson-42', lessonVersion: 3 });
  await press(detail, 'Back');
  assert.deepEqual(nav.routes(), ['Main', '10']);
  go(nav, '28');
  assert.deepEqual(nav.routes(), ['Main']);
  assert.equal(nav.getState().routes[0].params.screen, 'SafetyTab');
  go(nav, '10');
  await press(detail, 'Pawch home');
  assert.deepEqual(nav.routes(), ['Main']);
  assert.equal(nav.getState().routes[0].params.screen, 'HomeTab');
});

test('navigating between iOS tab roots uses tab history and retains all five destinations', () => {
  const { go } = load('src/pawch/ui.tsx'), { destinations } = load('src/pawch/navigation.ts');
  const cfg = { routeNames: destinations.map(row => row[0]), routeParamList: {}, routeGetIdList: {} };
  const router = TabRouter({ backBehavior: 'history' });
  let state = router.getInitialState(cfg);
  const apply = action => { state = router.getStateForAction(state, action, cfg); assert.ok(state); };
  const nav = { getState: () => state, navigate: name => apply(CommonActions.navigate(name)) };
  for (const [name, , , id] of destinations) {
    go(nav, id);
    assert.equal(state.routes[state.index].name, name);
  }
  apply(CommonActions.goBack());
  assert.equal(state.routes[state.index].name, 'LearnTab');
});
