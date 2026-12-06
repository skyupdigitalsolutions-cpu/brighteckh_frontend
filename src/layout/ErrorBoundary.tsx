// Crash containment. A render error anywhere below shows an error card instead of React unmounting the whole tree
// (a white page). Two placements (App.tsx):
//   - top level, around everything (router, auth, query client): last resort, offers reload / home;
//   - around each shell's routed page (DesktopShell), so the nav stays usable; `resetKey` = the path, so moving to
//     another page clears the error (without remounting the page on every navigation, as a React `key` would).
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { IconAlertTriangle, IconHome, IconRefresh } from '@tabler/icons-react';
import { Ic } from '../ui/desktop/Icon';

type Props = { children: ReactNode; resetKey?: string; /** 'app' = full-screen card (no shell around it); 'page' = card inside the shell. */ variant?: 'app' | 'page' };
type State = { error: Error | null };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const page = this.props.variant === 'page';
    return (
      <div className={page ? 'flex w-full justify-center py-[48px]' : 'flex min-h-screen w-full items-center justify-center bg-canvas p-[24px]'}>
        <div role="alert" data-testid="error-boundary"
          className="glass-strong flex w-[560px] max-w-full flex-col items-center gap-[12px] rounded-t-card px-[24px] py-[40px] text-center shadow-glass">
          <div className="flex h-[64px] w-[64px] items-center justify-center overflow-clip rounded-[32px] bg-st-blocked-bg">
            <Ic icon={IconAlertTriangle} size={30} className="text-st-blocked-fg" />
          </div>
          <h2 className="text-[18px] font-semibold leading-[24px] text-fg">Something went wrong on this screen</h2>
          <p className="text-[14px] leading-[20px] text-fg-2">
            Nothing was saved by the error itself. Reload to try again; if it keeps happening, tell the admin what you clicked.
          </p>
          <code className="max-w-full break-words rounded-[8px] bg-subtle px-[8px] py-[4px] font-mono text-[12px] leading-[16px] text-fg-2">
            {error.message || error.name}
          </code>
          <div className="flex gap-[8px] pt-[4px]">
            <button type="button" onClick={() => window.location.reload()}
              className="inline-flex h-[40px] items-center gap-[6px] rounded-[12px] border border-line bg-surface px-[14px] text-[14px] font-medium text-fg">
              <Ic icon={IconRefresh} size={18} /> Reload
            </button>
            <button type="button" onClick={() => window.location.assign('/')}
              className="inline-flex h-[40px] items-center gap-[6px] rounded-[12px] border border-line bg-surface px-[14px] text-[14px] font-medium text-fg">
              <Ic icon={IconHome} size={18} /> Home
            </button>
          </div>
        </div>
      </div>
    );
  }
}
