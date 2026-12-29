// Engineer tab-bar destinations without a screen of their own before: Alerts (/jobs/alerts, the in-app notification list,
// full screen) and Account (/jobs/account: who is signed in, theme, change password, sign out).
import { useState } from 'react';
import { IconKey, IconLogout, IconMoon, IconSun } from '@tabler/icons-react';
import { useNavigate } from 'react-router-dom';
import { useUnreadCount } from '../../../api/notifications';
import { useAuth } from '../../../auth/AuthProvider';
import { NotificationPanel } from '../../../layout/NotificationBell';
import { Identity } from '../../../layout/UserMenu';
import { toggleTheme, useTheme } from '../../../lib/theme';
import { MobilePage } from '../../../ui/mobile';
import { Button } from '../../../ui/primitives';
import { useSortControl } from '../../../ui/desktop/listSort';

export function EngineerAlertsPage() {
  const unread = useUnreadCount().data?.unread ?? 0;
  const sortC = useSortControl('engineer.alerts');
  return (
    <MobilePage title="Alerts">
      <div className="flex w-full items-center justify-end">{sortC.control}</div>
      <NotificationPanel unread={unread} onClose={() => undefined} asPage sort={sortC.sort} />
    </MobilePage>
  );
}

export function EngineerAccountPage() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  return (
    <MobilePage title="Account">
      <section className="rounded-[10px] border border-line bg-surface p-4"><Identity /></section>
      <Button kind="secondary" block icon={theme === 'dark' ? <IconSun size={20} /> : <IconMoon size={20} />} onClick={toggleTheme}>
        {theme === 'dark' ? 'Light theme' : 'Dark theme'}
      </Button>
      <Button kind="secondary" block icon={<IconKey size={20} />} onClick={() => navigate('/change-password')}>Change password</Button>
      <Button kind="secondary" block busy={busy} icon={<IconLogout size={20} />} onClick={async () => { setBusy(true); await logout(); }}>
        Sign out
      </Button>
    </MobilePage>
  );
}
