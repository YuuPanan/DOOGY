import { useEffect, useRef, useState } from 'react';
import Constants from 'expo-constants';
import { PawchWelcome } from '../pawch/Welcome';
import { DemoAppProvider } from './DemoAppProvider.ios';
import { Button, Loading, Notice, PageFrame, Row } from '../pawch/ui';
import { DEMO_ACCOUNT, openLocalValidation, type LocalStorage } from './storage';
import type { EntryProps } from './PreviewEntry';

const entryStartedAt = performance.now();

function DemoPreview({ Online, Pages }: EntryProps) {
  const [mode, setMode] = useState<'restoring' | 'welcome' | 'accounts' | 'signing-in' | 'demo' | '02' | '06'>('restoring');
  const [repository, setRepository] = useState<LocalStorage>();
  const [welcomeVisible, setWelcomeVisible] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const firstLayout = useRef(true);
  useEffect(() => {
    if (mode !== 'restoring' && mode !== 'signing-in') return;
    let active = true;
    async function enterAccount() {
      const cache = await openLocalValidation();
      if (!active) return;
      if (mode === 'signing-in') await cache.setDemoSignedIn(true);
      else if (!await cache.isDemoSignedIn()) {
        if (active) setMode('welcome');
        return;
      }
      if (active) { setRepository(cache); setMode('demo'); }
    }
    enterAccount().catch(error => {
      if (!active) return;
      setFailure(error instanceof Error ? error.message : String(error));
      setMode(mode === 'restoring' ? 'welcome' : 'accounts');
    });
    return () => { active = false; };
  }, [mode]);

  const back = () => setMode('welcome');
  const chooseAccount = () => setMode('accounts');
  if (mode === 'restoring' || mode === 'signing-in') return <PageFrame screenId="demo-loading" back={false}>
    <Loading text="正在读取本机账号缓存…" />
  </PageFrame>;
  if (mode === 'demo' && repository) return <DemoAppProvider repository={repository} welcomeVisible={welcomeVisible} onExit={() => {
    setRepository(undefined);
    setWelcomeVisible(false);
    setMode('accounts');
  }}><Pages onWelcomeChange={setWelcomeVisible} /></DemoAppProvider>;
  if (mode === 'accounts') return <PageFrame screenId="account-picker" title="选择账号" kicker="返回欢迎页" onBack={back} safeBottom>
    <Row title={DEMO_ACCOUNT.name} subtitle={`${DEMO_ACCOUNT.email} · 本机缓存，免密使用`} tone="sage"
      onPress={() => { setFailure(null); setMode('signing-in'); }} />
    {failure !== null && <Notice tone="error" text={`无法读取演示账号缓存，请点账号重试。\n${failure}`} />}
    <Button title="使用其他账号" secondary onPress={() => setMode('06')} />
  </PageFrame>;
  if (mode === '02' || mode === '06') return <Online guestScreen={mode} onLeaveOnline={back} onSwitchUser={chooseAccount} />;
  return <PawchWelcome onRegister={() => setMode('02')} onLogin={chooseAccount} onChooseAccount={chooseAccount}
    onFirstLayout={() => {
      if (!firstLayout.current) return;
      firstLayout.current = false;
      console.info('DOOGY_LOCAL_TIMING', JSON.stringify({ operation: 'js-entry-to-welcome', durationMs: performance.now() - entryStartedAt }));
    }} />;
}

export default function PreviewEntry(props: EntryProps) {
  return Constants.expoConfig?.extra?.iosLocalValidation === true ? <DemoPreview {...props} /> : <props.Online />;
}
