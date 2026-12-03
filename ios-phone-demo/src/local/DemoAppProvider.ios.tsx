import { useCallback, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { Alert, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { readIdentity } from '../lib/restoreIdentity';
import { Button, Loading, Notice, PageFrame, palette } from '../pawch/ui';
import { Context } from '../state/AppContext';
import type { Row } from '../types';
import { DemoApi } from './demoApi';
import type { LocalStorage } from './storage';

type Props = PropsWithChildren<{ repository: LocalStorage; onExit(): Promise<void> | void; welcomeVisible?: boolean }>;

export function DemoAppProvider({ repository, onExit, welcomeVisible = false, children }: Props) {
  const api = useMemo(() => new DemoApi(repository), [repository]);
  const [identity, setIdentity] = useState<Awaited<ReturnType<typeof readIdentity>>>();
  const [selected, setSelected] = useState<string | null>(null);
  const [failure, setFailure] = useState(''), [attempt, setAttempt] = useState(0);
  const mounted = useRef(false), reads = useRef(0), selections = useRef(0);
  const refreshIdentity = useCallback(async () => {
    const read = ++reads.current, selection = selections.current;
    const [next, id] = await Promise.all([readIdentity(api), repository.getSelectedPetId()]);
    if (!mounted.current || read !== reads.current) return;
    setIdentity(next);
    if (selection === selections.current) setSelected(id);
  }, [api, repository]);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    setFailure('');
    (async () => {
      await repository.ensureDemoPet();
      if (active) await refreshIdentity();
    })().catch(error => { if (active) setFailure(error instanceof Error ? error.message : String(error)); });
    return () => { active = false; mounted.current = false; reads.current++; selections.current++; };
  }, [repository, refreshIdentity, attempt]);

  async function selectPetAndWait(id: string) {
    ++selections.current;
    await repository.selectPet(id);
    if (mounted.current) setSelected(id);
  }
  function selectPet(id: string) {
    const pending = selectPetAndWait(id), selection = selections.current;
    void pending.catch(error => {
      if (mounted.current && selection === selections.current) Alert.alert('无法切换本机宠物', error instanceof Error ? error.message : String(error));
    });
  }
  async function signOut() {
    await repository.setDemoSignedIn(false);
    await api.logout();
    await onExit();
  }

  if (!identity) return <PageFrame back={false} screenId="demo-loading">
    {failure ? <><Notice tone="error" text={`演示账号资料读取失败。\n${failure}`} />
      <Button title="重新读取" onPress={() => setAttempt(n => n + 1)} />
      <Button title="返回账号选择" secondary run={signOut} /></> : <Loading text="正在读取本机宠物资料…" />}
  </PageFrame>;
  const pets: Row[] = identity.animals.items, households: Row[] = identity.families.items;
  const pet = pets.find(item => item.id === selected) ?? pets[0] ?? null;
  const household = households.find(item => item.id === pet?.household_id) ?? households[0] ?? null;
  const otherAccount = async (): Promise<never> => { throw new Error('请退出演示账号，然后选择“使用其他账号”。'); };
  return <Context.Provider value={{ api, isDemo: true, authenticated: true, booting: false, user: identity.profile,
    households, pets, pet, household, onboarding: identity.guide, region: 'cn', serverUrl: '', configurable: false,
    epoch: 0, restoreError: null, canRetryRestore: false, retryRestore: refreshIdentity, refreshIdentity, selectPet, selectPetAndWait,
    configure: otherAccount, authenticate: otherAccount, signOut }}>
    <View style={{ flex: 1 }}>{children}</View>
    {!welcomeVisible && <SafeAreaView edges={['bottom']} style={{ backgroundColor: palette.canvas }}>
      <Text style={{ textAlign: 'center', paddingVertical: 2, fontSize: 11, color: palette.inkMuted }}>Pawch 演示账号 · 本机缓存 · Baku 的预置数据为演示样例</Text>
    </SafeAreaView>}
  </Context.Provider>;
}
