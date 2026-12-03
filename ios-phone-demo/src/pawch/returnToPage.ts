import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Platform } from 'react-native';
import { go } from './ui';

type PageParams = Record<string, string | number | boolean | undefined>;
type PawchStack = NativeStackNavigationProp<Record<string, PageParams | undefined>>;

export function returnToPage(navigation: PawchStack, screenId: string, params: PageParams = {}, defaults: PageParams = {}) {
  if (Platform.OS !== 'ios') return go(navigation, screenId);
  if (navigation.isFocused?.() === false) return;
  const { routes, index } = navigation.getState();
  for (let previous = index - 1; previous >= 0; previous--) {
    const route = routes[previous];
    if (route.name !== 'Pawch' || route.params?.screenId !== screenId) continue;
    const matches = Object.entries(params).every(([key, value]) => (route.params?.[key] ?? defaults[key]) === value);
    if (matches) return navigation.pop(index - previous);
  }
  navigation.replace('Pawch', { ...params, screenId });
}
