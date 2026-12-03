import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Body, Button, Heading, Notice, PageFrame, Row, go } from '../pawch/ui';
import { useApp } from '../state/AppContext';
import type { AppScreenProps } from '../types';

export function PetPickerScreen({ navigation, onSwitchUser }: AppScreenProps & { onSwitchUser?: () => void }) {
  const { user, pet, pets, households, selectPetAndWait, signOut } = useApp();
  const sourcePet = useRef(pet?.id), locked = useRef(false), mounted = useRef(true);
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState(''), [confirming, setConfirming] = useState(false);
  const account = [user?.display_name, user?.email].filter(Boolean).join(' · ') || '当前账号';
  const otherPets = pets.filter(item => item.id !== pet?.id);
  const sameSource = pet?.id === sourcePet.current;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useLayoutEffect(() => { navigation.setOptions({ gestureEnabled: !busy && sameSource }); }, [navigation, busy, sameSource]);

  async function perform(action: () => void | Promise<void>) {
    if (locked.current || !mounted.current || !navigation.isFocused()) return;
    locked.current = true; setBusy(true); setFailure('');
    try { await action(); }
    catch (error) { if (mounted.current) setFailure(error instanceof Error ? error.message : '操作失败，请重试。'); }
    finally { locked.current = false; if (mounted.current) setBusy(false); }
  }
  const home = { name: 'Main', params: { screen: 'HomeTab' } };
  const today = () => navigation.reset({ index: 0, routes: [home] });
  const back = () => sameSource && navigation.canGoBack() ? navigation.goBack() : today();
  const welcome = () => navigation.reset({ index: 1, routes: [home, { name: 'Pawch', params: { screenId: '01' } }] });
  const select = (id: string) => perform(async () => {
    await selectPetAndWait(id);
    if (mounted.current && navigation.isFocused()) today();
  });

  return <PageFrame screenId="pet-picker" title="宠物与账号" brand={false} kicker="返回" safeBottom
    onBack={() => perform(confirming ? () => setConfirming(false) : back)}>
    {!!failure && <Notice text={failure} tone="error" />}
    {confirming ? <>
      <Heading>切换用户</Heading>
      <Body>{`将退出 ${account}。下次使用此账号时仍可查看原有宠物和记录。`}</Body>
      <Button title="确认切换用户" disabled={busy} run={() => perform(async () => { await signOut(); onSwitchUser?.(); })} />
      <Button title="取消" secondary disabled={busy} onPress={() => perform(() => setConfirming(false))} />
    </> : <>
      <Heading>当前账号</Heading>
      <Row title="个人资料" subtitle={account} disabled={busy} onPress={() => perform(() => navigation.navigate('Profile'))} />
      <Row title="切换用户" disabled={busy} onPress={() => perform(() => setConfirming(true))} />
      <Heading>当前宠物</Heading>
      {pet ? <>
        <Row title={`继续查看 ${pet.name}`} subtitle={households.find(item => item.id === pet.household_id)?.name} value="✓" tone="sage" disabled={busy} onPress={() => perform(back)} />
        <Row title="查看宠物档案" disabled={busy} onPress={() => perform(() => go(navigation, '07'))} />
      </> : <Body>此账号还没有宠物档案。</Body>}
      {!!otherPets.length && <Heading>其他宠物</Heading>}
      {otherPets.map(item => <Row key={item.id} title={`切换到 ${item.name}`} subtitle={households.find(family => family.id === item.household_id)?.name}
        disabled={busy} onPress={() => select(item.id)} />)}
      {households.some(item => ['owner', 'caregiver'].includes(item.role)) &&
        <Row title="添加宠物" disabled={busy} onPress={() => perform(() => go(navigation, '03', { newPet: true }))} />}
      <Button title="返回 Today" disabled={busy} onPress={() => perform(today)} />
      <Button title="返回欢迎页" secondary disabled={busy} onPress={() => perform(welcome)} />
    </>}
  </PageFrame>;
}
