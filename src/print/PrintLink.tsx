// "Print" button for a detail screen: opens the shell-free print view (src/print/routes.tsx).
import { IconPrinter } from '@tabler/icons-react';
import { ButtonLink, Ic } from '../ui/desktop';

export function PrintLink({ to, label = 'Print', className }: { to: string; label?: string; className?: string }) {
  return <ButtonLink kind="secondary" to={to} className={className} icon={<Ic icon={IconPrinter} size={18} />}>{label}</ButtonLink>;
}
