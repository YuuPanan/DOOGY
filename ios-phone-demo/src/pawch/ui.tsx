import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleProp, StyleSheet, Text, TextInput, TextInputProps, TextStyle, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { isRunningInExpoGo } from 'expo';
import { useApp } from '../state/AppContext';
import { Asset } from './assets';
import designTokens from '../../assets/pawch/design-tokens.json';
import { destinations, showTab } from './navigation';

export const palette = designTokens.palette;
export const geometry = designTokens.geometry;
// Expo Go's 44 pt Tools button uses a 10 pt margin and a 10 pt touch halo at the top right.
const reserveToolsCorner = Platform.OS === 'ios' && isRunningInExpoGo();
export function go(navigation: any, screenId: string, params: Record<string, any> = {}) {
  if (Platform.OS === 'ios' && !Object.keys(params).length) {
    const tab = destinations.find(item => item[3] === screenId);
    if (tab) return showTab(navigation, tab[0]);
  }
  if (navigation.push) navigation.push('Pawch', { ...params, screenId });
  else navigation.navigate('Pawch', { ...params, screenId });
}
export function openPetMenu(navigation: any) {
  if (Platform.OS !== 'ios') return go(navigation, '07');
  const stack = navigation.getState?.()?.type === 'tab' ? navigation.getParent?.() ?? navigation : navigation;
  return stack.navigate('PetPicker');
}
type PageProps = React.PropsWithChildren<{ screenId: string; title?: string; titleStyle?: StyleProp<TextStyle>; subtitle?: string; kicker?: string; footer?: React.ReactNode; brand?: boolean; back?: boolean; backLabel?: string; onBack?: () => void; onBrandPress?: () => void; guestAccount?: { label: string; onPress: () => void; disabled?: boolean }; compactFooter?: boolean; safeBottom?: boolean }>;
export function Page({ navigation, onBack, onBrandPress, ...props }: PageProps & { navigation?: any }) {
  const { authenticated, pet } = useApp();
  const today = authenticated && Platform.OS === 'ios' && props.screenId === '09';
  const home = () => {
    if (!authenticated) return go(navigation, '01');
    if (Platform.OS === 'ios') return showTab(navigation, 'HomeTab');
    navigation?.navigate('Main', { screen: 'HomeTab' });
  };
  return <PageFrame {...props} authenticated={authenticated} petName={pet?.name} onBrandPress={onBrandPress ?? home}
    kicker={today ? '返回欢迎页' : props.kicker} backLabel={today ? '返回欢迎页' : props.backLabel}
    onBack={onBack ?? (() => today ? navigation.navigate('Pawch', { screenId: '01' }) : navigation?.canGoBack?.() ? navigation.goBack() : home())}
    onProfilePress={() => openPetMenu(navigation)} />;
}
export function PageFrame({ screenId, title, titleStyle, subtitle, kicker, children, footer, brand = true, back = true, backLabel = 'Back', onBack, onBrandPress, guestAccount, compactFooter, safeBottom = compactFooter, authenticated = false, petName, onProfilePress }: PageProps & { authenticated?: boolean; petName?: string; onProfilePress?: () => void }) {
  const insets = useSafeAreaInsets();
  const bottom = safeBottom && { paddingBottom: Math.max(24, insets.bottom) };
  return <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}><View testID={`pawch-screen-${screenId}`} style={s.frame}>
    {brand && <View style={[s.brand, { marginTop: Math.max(0, 44 - insets.top) - 6 }, reserveToolsCorner && { paddingRight: 40 }]}>{onBrandPress ? <Pressable accessibilityRole="button" accessibilityLabel="Pawch home" onPress={onBrandPress}><Asset name="pawch-wordmark" /></Pressable> : <Asset name="pawch-wordmark" />}
      {authenticated && <Pressable accessibilityRole="button" accessibilityLabel={Platform.OS === 'ios' ? '切换宠物或账号' : 'Open pet profile'}
        pointerEvents={Platform.OS === 'ios' ? 'box-only' : undefined} hitSlop={Platform.OS === 'ios' ? 8 : undefined}
        onPress={onProfilePress} style={Platform.OS === 'ios' ? ({ pressed }) => [s.avatar, pressed && { opacity: 0.65 }] : s.avatar}>
        <Text style={s.initial}>{petName?.slice(0, 1) ?? '+'}</Text>
      </Pressable>}
      {!authenticated && Platform.OS === 'ios' && guestAccount && <Pressable accessibilityRole="button" accessibilityLabel={guestAccount.label}
        disabled={guestAccount.disabled} hitSlop={8} onPress={guestAccount.onPress} style={s.avatar}>
        <View pointerEvents="none"><Asset name="baku-avatar" /></View>
      </Pressable>}
      {!authenticated && Platform.OS !== 'ios' && <Asset name="baku-avatar" />}
    </View>}
    <KeyboardAvoidingView style={s.scroll} behavior={Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined} keyboardVerticalOffset={Math.max(44, insets.top) + 56}><ScrollView style={s.scroll} contentContainerStyle={!footer && bottom ? [s.content, bottom] : s.content} keyboardShouldPersistTaps="handled">
      {back && <Pressable accessibilityRole="button" accessibilityLabel={backLabel} onPress={onBack} style={s.breadcrumb}><Text style={s.back}>‹</Text><Text style={s.kicker}>{kicker ?? (Platform.OS === 'ios' ? backLabel : authenticated ? `${petName ?? 'YOUR COMPANION'}'S FIELD JOURNAL` : 'LIFE TOGETHER, A LITTLE CLEARER')}</Text></Pressable>}
      {!back && !!kicker && <View style={{ minHeight: 36, justifyContent: 'center' }}><Text style={s.kicker}>{kicker}</Text></View>}
      {!!title && <Text accessibilityRole="header" style={[s.title, [...title].reduce((count, character) => count + (character.charCodeAt(0) > 255 ? 1.6 : 1), 0) > 24 && { fontSize: 26, lineHeight: 32 }, titleStyle]}>{title}</Text>}{!!subtitle && <Text style={s.subtitle}>{subtitle}</Text>}
      {children}
    </ScrollView>{!!footer && <View testID={`pawch-footer-${screenId}`} style={[s.footer, bottom, !compactFooter && ['01', '02', '03', '04', '05', '06'].includes(screenId) && { paddingBottom: screenId === '01' ? 124 : 108 }]}>{footer}</View>}</KeyboardAvoidingView>
  </View></SafeAreaView>;
}
export function Button({ title, onPress, run, onDone, disabled = false, secondary = false, variant, success, testID }: { title: string; onPress?: () => any; run?: () => Promise<any>; onDone?: (value: any) => any; disabled?: boolean; secondary?: boolean; variant?: 'primary' | 'secondary' | 'danger'; success?: string; testID?: string }) {
  const lock = useRef(false), mounted = useRef(true), disabledRef = useRef(disabled); disabledRef.current = disabled;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState(false);
  const pale = secondary || variant === 'secondary';
  return <View><Pressable testID={testID} accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: disabled || busy, busy }} disabled={disabled || busy} style={({ pressed }) => [s.button, pale && s.secondary, variant === 'danger' && { backgroundColor: '#A33235' }, (disabled || busy || pressed) && { opacity: 0.55 }]} onPress={async () => {
    if (!mounted.current || lock.current || disabledRef.current) return; lock.current = true; setBusy(true); setError(''); setDone(false);
    try { const result = await (run ? run() : onPress?.()); if (!mounted.current) return; await onDone?.(result); if (mounted.current) setDone(true); }
    catch (failure) { if (mounted.current) setError(failure instanceof Error ? failure.message : 'Unable to complete. Please retry.'); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }}><Text style={[s.buttonText, pale && { color: palette.forest }]}>{busy ? 'Please wait…' : title}</Text></Pressable>{!!error && <Notice tone="error" text={error} />}{done && !!success && <Notice tone="success" text={success} />}</View>;
}
export function Field({ label, ...props }: TextInputProps & { label: string }) { return <View style={s.field}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} autoCapitalize="none" placeholderTextColor={palette.inkMuted} {...props} style={[s.input, props.multiline && { minHeight: 48, textAlignVertical: 'top' }, props.style]} /></View>; }
export function Card({ title, tone = 'white', children }: React.PropsWithChildren<{ title?: string; tone?: 'white' | 'sage' | 'alert' | 'forest' }>) { return <View style={[s.card, { backgroundColor: tone === 'forest' ? palette.forest : tone === 'sage' ? palette.sage : tone === 'alert' ? palette.uncertainFill : palette.white }]}>{!!title && <Heading>{title}</Heading>}{children}</View>; }
export function Row({ title, subtitle, value, onPress, tone = 'white', disabled = false }: { title: string; subtitle?: string; value?: string | number | null; onPress?: () => any; tone?: 'white' | 'sage' | 'alert'; disabled?: boolean }) { const body = <><View style={{ flex: 1, gap: 4 }}><Text style={s.rowTitle}>{title}</Text>{!!subtitle && <Text style={s.rowCaption}>{subtitle}</Text>}</View>{value != null && <Text style={s.rowTitle}>{value}</Text>}{onPress && <Text style={s.chevron}>›</Text>}</>;
  const style = [s.listRow, { backgroundColor: tone === 'sage' ? palette.sage : tone === 'alert' ? palette.uncertainFill : palette.white }, disabled && { opacity: 0.55 }];
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={title} disabled={disabled} onPress={onPress} style={style}>{body}</Pressable> : <View style={style}>{body}</View>;
}
export function Notice({ text, tone = 'info' }: { text?: any; tone?: 'info' | 'error' | 'success' | 'warning' }) { return text ? <View style={[s.notice, { backgroundColor: tone === 'error' ? '#FFF0ED' : tone === 'warning' ? palette.uncertainFill : palette.sage }]}><Text style={[s.body, { color: tone === 'error' ? '#A33235' : tone === 'warning' ? palette.uncertainInk : palette.forest }]}>{String(text)}</Text></View> : null; }
export function Pill({ title, label, selected, onPress, disabled }: { title?: string; label?: string; selected?: boolean; onPress?: () => any; disabled?: boolean }) { return <Pressable accessibilityRole="button" accessibilityLabel={title ?? label} accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress} style={[s.pill, selected && { backgroundColor: palette.forest }, disabled && { opacity: 0.5 }]}><Text style={{ color: selected ? palette.white : palette.forest, fontSize: 13 }}>{title ?? label}</Text></Pressable>; }
export function Heading({ children }: React.PropsWithChildren) { return <Text accessibilityRole="header" style={s.heading}>{children}</Text>; }
export function Body({ children }: React.PropsWithChildren) { return <Text style={s.body}>{children}</Text>; }
export function Caption({ children }: React.PropsWithChildren) { return <Text style={s.caption}>{children}</Text>; }
export function Loading({ text = 'Loading your journal…' }: { text?: string }) { return <View style={s.row}><ActivityIndicator color={palette.forest} /><Caption>{text}</Caption></View>; }
export const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: 8 }, split: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }, title: { fontSize: 32, lineHeight: 38, fontWeight: '700', color: palette.forest }, body: { fontSize: 15, lineHeight: 21, color: palette.forest }, caption: { fontSize: 13, lineHeight: 18, color: palette.inkMuted }, metric: { fontSize: 44, lineHeight: 52, fontWeight: '700', color: palette.forest } });
const s = StyleSheet.create({ safe: { flex: 1, backgroundColor: palette.canvas }, frame: { flex: 1, width: '100%', maxWidth: geometry.artboard[0], alignSelf: 'center' }, brand: { marginTop: 38, height: 62, marginHorizontal: 24, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, avatar: { width: 50, height: 50, borderRadius: 25, backgroundColor: palette.citron, justifyContent: 'center', alignItems: 'center' }, initial: { color: palette.forest, fontSize: 25, fontWeight: '700' }, scroll: { flex: 1 }, content: { flexGrow: 1, paddingHorizontal: 24, paddingBottom: 24, gap: 10 }, breadcrumb: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 36 }, back: { fontSize: 30, lineHeight: 30, color: palette.forest }, kicker: { color: palette.inkMuted, fontSize: 10, fontWeight: '600', textTransform: 'uppercase' }, title: styles.title, subtitle: { color: palette.inkMuted, fontSize: 14, lineHeight: 20, marginBottom: 8 }, footer: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 24, gap: 4 }, button: { height: geometry.button.height, backgroundColor: palette.forest, borderRadius: geometry.button.radius, alignItems: 'center', justifyContent: 'center', marginVertical: 3, paddingHorizontal: 12 }, secondary: { backgroundColor: palette.sage }, buttonText: { fontSize: 16, fontWeight: '600', color: palette.white }, field: { paddingHorizontal: 16, paddingVertical: 10, backgroundColor: palette.white, borderRadius: 16, gap: 4 }, label: { fontSize: 12, lineHeight: 16, fontWeight: '600', color: palette.inkMuted }, input: { color: palette.forest, fontSize: 16, lineHeight: 22, minHeight: 24, paddingVertical: 0 }, card: { padding: 20, borderRadius: 20, gap: 12 }, heading: { fontSize: 20, lineHeight: 25, fontWeight: '700', color: palette.forest }, rowCaption: { fontSize: 12, lineHeight: 16, color: palette.inkMuted }, rowTitle: { fontSize: 16, lineHeight: 20, fontWeight: '600', color: palette.forest }, listRow: { paddingHorizontal: 16, paddingVertical: 12, minHeight: geometry.listRow.height, borderRadius: geometry.listRow.radius, flexDirection: 'row', alignItems: 'center', gap: 10 }, chevron: { fontSize: 26, color: palette.forest }, body: styles.body, caption: styles.caption, notice: { borderRadius: 18, padding: 16, marginVertical: 3 }, row: styles.row, pill: { borderRadius: 19, paddingHorizontal: 14, minHeight: 38, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.sage } });
