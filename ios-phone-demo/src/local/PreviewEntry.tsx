import type { ComponentType } from 'react';

export type OnlineProps = { guestScreen?: '02' | '06'; onLeaveOnline?: () => void; onSwitchUser?: () => void; onWelcomeChange?: (visible: boolean) => void };
export type EntryProps = { Online: ComponentType<OnlineProps>; Pages: ComponentType<OnlineProps> };

export default function PreviewEntry({ Online }: EntryProps) {
  return <Online />;
}
