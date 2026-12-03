const assert = require('node:assert/strict');
const { test } = require('node:test');
const { StackRouter, CommonActions, StackActions } = require('@react-navigation/routers');
const { screenModule, render, change, deferred } = require('./helpers/render-screen.cjs');

const home = { name: 'Main', params: { screen: 'HomeTab' } };
const detail = { name: 'Pawch', params: { screenId: '21', recordId: 'meal-of-a' } };
const first = { id: 'a', name: '豆豆', household_id: 'family' }, second = { ...first, id: 'b', name: '米粒' };
async function mount(t, extra = {}, source = [home, detail]) {
  const router = StackRouter({}), config = { routeNames: ['Main', 'Pawch', 'Profile', 'PetPicker'], routeParamList: {}, routeGetIdList: {} };
  let state = router.getRehydratedState({ index: source.length, routes: [...source, { name: 'PetPicker' }] }, config);
  const dispatch = action => {
    const next = router.getStateForAction(state, action, config);
    assert.ok(next, 'navigation action must be handled');
    state = router.getRehydratedState(next, config);
  };
  const opts = {}, events = [];
  const navigation = { isFocused: () => state.routes[state.index].name === 'PetPicker', canGoBack: () => state.index > 0,
    goBack: () => dispatch(CommonActions.goBack()), navigate: (...args) => dispatch(CommonActions.navigate(...args)),
    push: (...args) => dispatch(StackActions.push(...args)), reset: args => dispatch(CommonActions.reset(args)), setOptions: args => Object.assign(opts, args) };
  const app = { user: { display_name: '阿青', email: 'aq@example.test' }, pets: [first, second], pet: first,
    households: [{ id: 'family', name: '阿青的家', role: 'owner' }],
    async selectPetAndWait(id) { events.push(id); app.pet = app.pets.find(pet => pet.id === id); },
    async signOut() { events.push('sign-out'); }, ...extra };
  const { PetPickerScreen } = screenModule('src/screens/PetPickerScreen.ios.tsx', app, { './assets': { Asset: () => null } });
  const tree = await render(PetPickerScreen, { navigation, route: {}, onSwitchUser: () => events.push('accounts') });
  t.after(() => change(() => tree.unmount()));
  const button = name => tree.root.findAllByType('Pressable').find(node => node.props.accessibilityLabel === name);
  const press = name => { const target = button(name); assert.ok(target, name); return change(() => target.props.onPress()); };
  return { tree, app, events, navigation, opts, button, press,
    routes: () => state.routes.map(({ name, params }) => params ? { name, params } : { name }) };
}

test('iOS picker displays identity and both pets; Back and the selected pet preserve the source detail and tab', async t => {
  for (const source of [[home, detail], [{ name: 'Main', params: { screen: 'LearnTab' } }]]) {
    for (const label of ['Back', '继续查看 豆豆']) {
      const f = await mount(t, {}, source);
      assert.match(JSON.stringify(f.tree.toJSON()), /阿青 · aq@example.test/);
      assert.ok(f.button('切换到 米粒'));
      await f.press(label);
      assert.deepEqual(f.routes(), source);
      assert.deepEqual(f.events, []);
    }
  }
});

test('iOS picker opens both profiles, adds a pet, and returns to Today or authenticated welcome', async t => {
  for (const [label, routes] of [
    ['查看宠物档案', [home, detail, { name: 'PetPicker' }, { name: 'Pawch', params: { screenId: '07' } }]],
    ['个人资料', [home, detail, { name: 'PetPicker' }, { name: 'Profile' }]],
    ['添加宠物', [home, detail, { name: 'PetPicker' }, { name: 'Pawch', params: { newPet: true, screenId: '03' } }]],
    ['返回 Today', [home]], ['返回欢迎页', [home, { name: 'Pawch', params: { screenId: '01' } }]],
  ]) {
    const f = await mount(t);
    await f.press(label); assert.deepEqual(f.routes(), routes); assert.deepEqual(f.events, []);
  }
  const empty = await mount(t, { pets: [], pet: null });
  assert.match(JSON.stringify(empty.tree.toJSON()), /此账号还没有宠物档案/);
  assert.equal(empty.button('查看宠物档案'), undefined); assert.ok(empty.button('添加宠物'));
});

test('iOS picker waits for a successful pet change, handles failure, and drops old detail history', async t => {
  const delay = deferred();
  let attempts = 0, shouldFail = true;
  const f = await mount(t, { async selectPetAndWait(id) {
    attempts++;
    if (shouldFail) await delay.promise;
    f.app.pet = f.app.pets.find(pet => pet.id === id); f.events.push(id);
  } });
  const switchPet = f.button('切换到 米粒').props.onPress, back = f.button('Back').props.onPress;
  let pending;
  await change(() => { pending = switchPet(); switchPet(); back(); });
  assert.equal(attempts, 1); assert.equal(f.opts.gestureEnabled, false);
  await change(async () => { delay.reject(new Error('无法写入本机缓存')); await pending; });
  assert.match(JSON.stringify(f.tree.toJSON()), /无法写入本机缓存/);
  assert.deepEqual(f.routes(), [home, detail, { name: 'PetPicker' }]); assert.equal(f.app.pet.id, first.id);
  shouldFail = false;
  const reset = f.navigation.reset;
  f.navigation.reset = () => { throw Error('导航暂不可用'); };
  await f.press('切换到 米粒');
  assert.match(JSON.stringify(f.tree.toJSON()), /导航暂不可用/);
  assert.equal(f.app.pet.id, second.id); assert.equal(f.opts.gestureEnabled, false);
  f.navigation.reset = reset;
  await f.press('Back');
  assert.deepEqual(f.routes(), [home]); assert.deepEqual(f.events, ['b']);

  const otherTab = await mount(t, {}, [{ name: 'Main', params: { screen: 'LearnTab' } }]);
  await otherTab.press('切换到 米粒');
  assert.deepEqual(otherTab.routes(), [home]); assert.deepEqual(otherTab.events, ['b']);
});

test('switching users requires confirmation; cancellation and a failed sign-out keep the account', async t => {
  const delay = deferred();
  let shouldFail = true;
  const f = await mount(t, { async signOut() {
    if (shouldFail) throw Error('无法退出');
    f.events.push('sign-out'); await delay.promise;
  } });
  await f.press('切换用户'); assert.deepEqual(f.events, []);
  await f.press('取消'); assert.ok(f.button('切换用户')); assert.deepEqual(f.events, []);
  await f.press('切换用户');
  await f.press('确认切换用户');
  assert.match(JSON.stringify(f.tree.toJSON()), /无法退出/); assert.deepEqual(f.events, []);
  shouldFail = false;
  const confirm = f.button('确认切换用户').props.onPress;
  let pending;
  await change(() => { pending = confirm(); confirm(); });
  assert.deepEqual(f.events, ['sign-out']);
  await change(() => f.tree.unmount()); // Clearing online identity unmounts the authenticated stack.
  await change(async () => { delay.resolve(); await pending; });
  assert.deepEqual(f.events, ['sign-out', 'accounts']);
});
