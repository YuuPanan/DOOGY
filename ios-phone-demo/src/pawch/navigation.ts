export const destinations = [
  ['HomeTab', 'Today', 'nav-today', '09'],
  ['SafetyTab', 'Safety', 'nav-safety', '28'],
  ['UnderstandTab', 'Understand', 'nav-understand', '42'],
  ['LearnTab', 'Learn', 'nav-learn', '48'],
  ['AskTab', 'Ask AI', 'nav-ask-ai', '51'],
] as const;

export function showTab(navigation: any, screen: string) {
  if (navigation.getState?.()?.type === 'tab') navigation.navigate(screen);
  else if (navigation.popTo) navigation.popTo('Main', { screen });
  else navigation.navigate('Main', { screen });
}
