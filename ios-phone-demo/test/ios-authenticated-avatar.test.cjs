const assert = require('node:assert/strict');
const test = require('node:test');
const nav = require('@react-navigation/core');
const { React, render, change, screenModule } = require('./helpers/render-screen.cjs');

test('authenticated iOS avatar opens Pets & accounts from the Today tab and returns to its source detail', async t => {
  const ref = nav.createNavigationContainerRef();
  const pet = { id: 'pet', name: 'Baku', household_id: 'f' };
  const app = { authenticated: true, isDemo: true, api: { origin: 'local', baseUrl: 'local', get: async () => ({}) },
    user: { id: 'owner' }, households: [{ id: 'f', role: 'owner' }], pet, pets: [pet], onboarding: { next_step: 'done' } };
  const assets = { Asset: () => null };
  const mocks = { './assets': assets, './src/pawch/assets': assets, '../ui/MediaCapture': { MediaCapture: () => null } };
  let describeRoot;
  // The app registers the real routes. Only the UIKit presentations are replaced by their focused scene.
  function navigator(router) {
    function Navigator(props) {
      const { state, describe, descriptors, render } = nav.useNavigationBuilder(router, props);
      if (router === nav.StackRouter) describeRoot = name => describe({ name, key: name }, true).options;
      return render(descriptors[state.routes[state.index].key].render());
    }
    return nav.createNavigatorFactory(Navigator)();
  }
  const { default: App } = screenModule('App.tsx', app, {
    ...mocks, './src/screens/PetPickerScreen': screenModule('src/screens/PetPickerScreen.ios.tsx', app, mocks, 'ios'),
    '@react-navigation/native': { ...nav, NavigationContainer: nav.BaseNavigationContainer, createNavigationContainerRef: () => ref, DefaultTheme: { colors: {} } },
    '@react-navigation/native-stack': { createNativeStackNavigator: () => navigator(nav.StackRouter) },
    '@react-navigation/bottom-tabs': { createBottomTabNavigator: () => navigator(nav.TabRouter) },
    'react-native-safe-area-context': { SafeAreaProvider: React.Fragment, SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 62, bottom: 34, left: 0, right: 0 }) },
    'expo': { isRunningInExpoGo: () => true }, 'expo-status-bar': { StatusBar: () => null }, './src/local/PreviewEntry': { __esModule: true, default: ({ Pages }) => React.createElement(Pages) },
    'expo-audio': {}, 'expo-file-system': {}, 'expo-sharing': {},
  }, 'ios');
  const tree = await render(App);
  t.after(() => change(() => tree.unmount()));
  const button = label => {
    const item = tree.root.findAllByType('Pressable').find(node => node.props.accessibilityLabel === label);
    assert.ok(item, label);
    return item;
  };
  for (const name of ['Main', 'Pawch', 'Onboarding', 'PetPicker']) {
    assert.equal(describeRoot(name).headerShown, false, name);
    assert.notEqual(typeof describeRoot(name).headerRight, 'function', name + ' must have no hidden header button');
  }
  assert.equal(typeof describeRoot('Profile').headerRight, 'function');
  for (const name of ['HomeTab', 'Pawch']) {
    assert.equal(ref.getCurrentRoute().name, name);
    const avatar = button('切换宠物或账号');
    assert.deepEqual(avatar.findAllByType('Text').map(text => text.props.children), ['B']);
    const headerStyle = Object.assign({}, ...avatar.parent.props.style);
    assert.ok(headerStyle.marginHorizontal + headerStyle.paddingRight >= 64, 'Circle clears the Expo Go Tools touch area');
    assert.equal(avatar.props.pointerEvents, 'box-only');
    assert.notDeepEqual(avatar.props.style({ pressed: true }), avatar.props.style({ pressed: false }));
    await change(() => avatar.props.onPress());
    assert.equal(ref.getCurrentRoute().name, 'PetPicker');
    button('切换用户');
    await change(() => button('Back').props.onPress());
    assert.equal(ref.getCurrentRoute().name, name);
    if (name === 'HomeTab') await change(() => button('Health overview').props.onPress());
    assert.equal(ref.getCurrentRoute().params.screenId, '10');
  }
});
