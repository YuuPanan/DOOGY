const assert = require('node:assert/strict');
const test = require('node:test');
const { StackActions, StackRouter } = require('@react-navigation/routers');
const { screenModule, render, change } = require('./helpers/render-screen.cjs');

const pet = { id: 'pet-a', household_id: 'family', name: 'Baku' };
const state = { authenticated: true, user: { id: 'owner' }, pet, households: [{ id: 'family', role: 'viewer' }],
  api: { baseUrl: 'local', async get(path) {
    if (path.endsWith('/overview')) return { pet };
    if (path.includes('/contacts?')) return { items: [{ id: 'friend', name: 'Alex', version: 1 }] };
    return { items: [] };
  } } };
const mocks = { './assets': { Asset: () => null }, '../ui/MediaCapture': { MediaCapture: () => null } };
const { PawchSafetyScreen } = screenModule('src/pawch/SafetyFlow.tsx', state, mocks, 'ios');
const { PawchBehaviorScreen } = screenModule('src/pawch/BehaviorFlow.tsx', state, mocks, 'ios');
const config = { routeNames: ['Main', 'Pawch'], routeParamList: {}, routeGetIdList: {} };
async function open(t, ids, params = {}) {
  const router = StackRouter({});
  let stack = router.getRehydratedState({ routes: [{ name: 'Main' }, ...ids.map(screenId => ({
    name: 'Pawch', params: { screenId, ...params[screenId] },
  }))] }, config);
  const apply = action => {
    const next = router.getStateForAction(stack, action, config); assert.ok(next);
    stack = router.getRehydratedState(next, config);
  };
  const nav = { getState: () => stack, push: (...args) => apply(StackActions.push(...args)),
    popTo: (...args) => apply(StackActions.popTo(...args)), pop: count => apply(StackActions.pop(count)),
    replace: (...args) => apply(StackActions.replace(...args)) };
  const id = ids.at(-1), tree = await render(parseInt(id, 10) < 40 ? PawchSafetyScreen : PawchBehaviorScreen,
    { screenId: id, navigation: nav, route: stack.routes[stack.index] });
  t.after(() => change(() => tree.unmount()));
  return { tree, routes: () => stack.routes.map(route => route.params?.screenId ?? route.name),
    top: () => stack.routes[stack.index], async press(label) {
      const target = tree.root.findAllByType('Pressable').find(node => node.props.accessibilityLabel === label);
      assert.ok(target, label); assert.ok(!target.props.disabled); await change(() => target.props.onPress());
    } };
}

test('iOS Safety Back and Cancel restore the original route and its parameters; bare location returns to SafetyTab', async t => {
  for (const [ids, label, target] of [
    [['29', '30'], 'Back to live status', '29'], [['31', '32'], 'Back to home boundary', '31'],
    [['38', '38a', '38b'], 'Cancel', '38'], [['38', '38a', '38b', '38c'], 'Back to emergency actions', '38'],
  ]) {
    const f = await open(t, ids, { [target]: { eventId: 'event-a' } });
    await f.press(label); assert.deepEqual(f.routes(), ['Main', target]); assert.equal(f.top().params.eventId, 'event-a');
  }
  const viewer = await open(t, ['31']);
  await viewer.press('Back to location'); assert.deepEqual(viewer.routes(), ['Main']); assert.equal(viewer.top().params.screen, 'SafetyTab');
});

test('iOS contact preview cancels review back to the draft and then closes it to emergency actions', async t => {
  const f = await open(t, ['38', '39']);
  await f.press('Alex');
  const input = f.tree.root.findByProps({ accessibilityLabel: '本地预览文字' });
  await change(() => input.props.onChangeText('Local draft'));
  await f.press('Preview for 1 contacts'); await f.press('Cancel preview');
  assert.deepEqual(f.routes(), ['Main', '38', '39']); assert.equal(input.props.value, 'Local draft');
  assert.doesNotMatch(JSON.stringify(f.tree.toJSON()), /Review local simulation/);
  await f.press('Cancel preview'); assert.deepEqual(f.routes(), ['Main', '38']);
});

test('iOS behavior demo cancel, retake and start over remove finished steps; forward actions keep their params', async t => {
  for (const [ids, label, expected] of [
    [['44', '44a'], 'Cancel demo', ['44']], [['44', '44b', '44c'], 'Cancel', ['44']],
    [['44', '44b', '44c', '44d'], 'Retake demo', ['44', '44b']],
    [['44', '44b', '44c', '44d', '44e'], 'Record another', ['44']],
  ]) {
    const f = await open(t, ids, { '44a': { demo: true } }); await f.press(label);
    assert.deepEqual(f.routes(), ['Main', ...expected]);
  }
  const f = await open(t, ['44', '44a'], { '44a': { demo: true } });
  await f.press('Stop and explore the sample'); assert.deepEqual(f.top().params, { screenId: '45', demo: true });
});
