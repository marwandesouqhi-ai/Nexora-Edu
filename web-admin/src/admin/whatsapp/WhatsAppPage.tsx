import { useEffect, useState } from 'react';
import type { PageProps, WhatsAppTarget } from '../pageTypes';
import { WhatsAppSupportPage } from '../WhatsAppSupportPage';
import { WhatsAppInbox } from './WhatsAppInbox';
import { WhatsAppSettings } from './WhatsAppSettings';

type Tab = 'chats' | 'settings' | 'web';
const TABS: { id: Tab; label: string }[] = [
  { id: 'chats', label: 'المحادثات' },
  { id: 'settings', label: 'إعدادات واتساب' },
  { id: 'web', label: 'واتساب ويب (يدوي)' },
];

/** WhatsApp in the admin platform. The shell shows it only to the owner and members with canManageSupport. */
export function WhatsAppPage(props: PageProps & { target: WhatsAppTarget | null; canOpenTeachers: boolean }) {
  const [tab, setTab] = useState<Tab>('chats');
  useEffect(() => {
    if (props.target) setTab('chats');
  }, [props.target]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-black text-slate-900 dark:text-white">دردشات واتساب</h1>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="أقسام واتساب">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
                tab === t.id ? 'accent-btn' : 'glass-card text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {tab === 'chats' ? <WhatsAppInbox {...props} /> : tab === 'settings' ? <WhatsAppSettings /> : <WhatsAppSupportPage {...props} />}
    </div>
  );
}
