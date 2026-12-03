import type { ReactNode } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Asset } from './assets';
import { Button, PageFrame, palette } from './ui';

type Props = {
  onRegister: () => void;
  onLogin: () => void;
  onChooseAccount?: () => void;
  onFirstLayout?: () => void;
  onHome?: () => void;
  onProfile?: () => void;
  petName?: string;
  authenticated?: boolean;
  children?: ReactNode;
};

export function PawchWelcome({ onRegister, onLogin, onChooseAccount, onFirstLayout, onHome, onProfile, petName, authenticated, children }: Props) {
  const actions = <>
    <Button title="Meet your new everyday" onPress={onRegister} />
    <Button title={authenticated ? 'Back to Today' : 'I already have an account'} secondary onPress={authenticated ? onLogin : onChooseAccount ?? onLogin} />
    {Platform.OS !== 'ios' && <Text style={s.footnote}>DOG WELLBEING, WITH A LITTLE WONDER</Text>}
  </>;
  return <PageFrame screenId="01" back={false} kicker={Platform.OS === 'ios' ? undefined : 'A LITTLE CLOSER, EVERY DAY'} authenticated={authenticated} petName={petName}
    onBrandPress={onHome} onProfilePress={onProfile} compactFooter={!!onFirstLayout}
    guestAccount={{ label: onChooseAccount ? 'Choose an account' : 'Sign in', onPress: onChooseAccount ?? onLogin }}
    footer={onFirstLayout ? <View onLayout={onFirstLayout} style={s.actions}>{actions}</View> : actions}>
    <Text accessibilityRole="header" style={s.title}>{'Life is better\nside by side.'}</Text>
    <Text style={s.subtitle}>More happy trails. Less second-guessing.</Text>
    <View style={s.artwork}><Asset name="welcome-baku" /></View>
    {children}
  </PageFrame>;
}
const s = StyleSheet.create({
  actions: { gap: 4 },
  title: { fontSize: 40, lineHeight: 48, fontWeight: '700', color: palette.forest },
  subtitle: { fontSize: 15, lineHeight: 21, color: palette.inkMuted, marginTop: -6 },
  artwork: { alignItems: 'center', justifyContent: 'center', minHeight: 270, marginTop: 6 },
  footnote: { color: palette.inkMuted, fontSize: 10, lineHeight: 14, textAlign: 'center' },
});
