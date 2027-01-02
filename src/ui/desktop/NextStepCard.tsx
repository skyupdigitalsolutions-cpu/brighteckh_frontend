// "Next step" card for every record page (sales enquiry / quote / order, job, return, warranty case). Source: GET /next-step/:kind/:id.
// Shows what to do next, which role does it, ONE button for the caller when it is their step (an in-page drawer bound by `key`,
// else a link to the doing role's screen), and when blocked the server's plain reason + exactly how to unblock it (with the fix
// button when the caller can do the fix). A compact stepper shows where the record is in its flow (wraps on phones).
import { IconAlertTriangle, IconArrowRight, IconCheck, IconCircleDashed, IconClock, IconLock } from '@tabler/icons-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMe } from '../../auth/AuthProvider';
import { useNextStep, type NextStep, type NextStepKind, type NextStepTask } from '../../api/nextStep';
import { Button, ButtonLink } from './Button';
import { Ic, cx } from './Icon';
import { errorBody } from './States';

import { anchorFor, focusAnchor, stepHref, useStepFocus, type NextStepActions } from './stepFocus';

export type { NextStepActions } from './stepFocus';

const GRADIENT = 'linear-gradient(155deg, rgba(218, 74, 60, 0.30) 14%, rgba(218, 74, 60, 0.07) 86%)';

export function NextStepCard({ kind, id, actions = {}, className, compact }: {
  kind: NextStepKind; id: string | null | undefined; actions?: NextStepActions; className?: string; compact?: boolean;
}) {
  const q = useNextStep(kind, id);
  if (!id) return null;
  if (q.isPending) {
    return (
      <section data-testid="next-step" aria-busy className={cx('flex w-full flex-col gap-[10px] rounded-[24px] border border-glass-border p-[20px]', className)} style={{ backgroundImage: GRADIENT }}>
        <Label>NEXT STEP</Label>
        <span className="h-[18px] w-[240px] animate-pulse rounded bg-subtle" />
      </section>
    );
  }
  if (q.isError) {
    return (
      <section data-testid="next-step" className={cx('flex w-full flex-col gap-[6px] rounded-[24px] border border-glass-border p-[20px]', className)}>
        <Label>NEXT STEP</Label>
        <p className="text-[14px] leading-[20px] text-fg-2">Couldn't work out the next step: {errorBody(q.error)}</p>
      </section>
    );
  }
  return <NextStepView ns={q.data} actions={actions} className={className} compact={compact} />;
}

export function NextStepView({ ns, actions = {}, className, compact }: { ns: NextStep; actions?: NextStepActions; className?: string; compact?: boolean }) {
  const me = useMe();
  useStepFocus(actions);
  const p = ns.primary as NextStepTask | null;
  const cont = ns.continues_at;
  const contHref = cont ? (cont.href_by_role[me.role] ?? null) : null;
  return (
    <section
      data-testid="next-step"
      data-step-key={p?.key ?? (ns.done ? 'DONE' : 'NONE')}
      aria-label="Next step"
      className={cx('flex w-full flex-col items-start gap-[12px] overflow-clip rounded-[24px] border border-glass-border p-[20px] backdrop-blur-[12px] sm:p-[24px]', className)}
      style={{ backgroundImage: ns.done ? undefined : GRADIENT }}
    >
      <div className="flex w-full flex-wrap items-center gap-[8px]">
        <Label>{ns.done ? 'STATUS' : 'NEXT STEP'}</Label>
        {p && <RoleChip task={p} />}
        {ns.record_number && <span className="ml-auto font-mono text-[12px] leading-[16px] text-fg-2">{ns.record_number}</span>}
      </div>
      <div className="flex w-full items-start gap-[10px]">
        {ns.done && <span className="mt-[2px] text-st-success-fg"><Ic icon={IconCheck} size={20} /></span>}
        <div className="flex min-w-0 flex-1 flex-col gap-[4px]">
          <h2 className="text-[18px] font-semibold leading-[24px] text-fg" data-testid="next-step-title">{ns.title}</h2>
          {ns.detail && <p className="text-[14px] leading-[20px] text-fg-2">{ns.detail}</p>}
        </div>
      </div>

      {p?.blocker && <BlockerBox task={p} actions={actions} />}
      {p?.warning && !p.blocker && <WarningBox task={p} actions={actions} />}
      {p && !p.blocker && <PrimaryAction task={p} actions={actions} />}
      {cont && contHref && (
        <ButtonLink to={contHref} kind={ns.done ? 'primary' : 'secondary'} icon={<Ic icon={IconArrowRight} size={18} />} className="w-full sm:w-auto">
          Open {cont.label}
        </ButtonLink>
      )}

      {ns.also.length > 0 && (
        <div className="flex w-full flex-col gap-[6px] border-t border-line pt-[10px]">
          <p className="text-[12px] font-semibold leading-[16px] text-fg-2">Also open</p>
          {ns.also.map((t) => <AlsoRow key={`${t.key}-${t.title}`} task={t} actions={actions} />)}
        </div>
      )}
      {!compact && ns.steps.length > 0 && <Stepper steps={ns.steps} />}
    </section>
  );
}

function Label({ children }: { children: string }) {
  return <p className="whitespace-nowrap text-[11px] font-semibold leading-[14px] tracking-[0.44px] text-fg-2">{children}</p>;
}

function RoleChip({ task }: { task: NextStepTask }) {
  const mine = task.viewer_can_act || (task.blocker?.viewer_can_fix ?? false);
  return (
    <span
      data-testid="next-step-role"
      className={cx('inline-flex items-center gap-[4px] rounded-t-badge border px-[8px] py-[2px] text-[11px] font-semibold leading-[14px] tracking-[0.44px]',
        mine ? 'border-st-progress-bd bg-st-progress-bg text-st-progress-fg' : 'border-st-neutral-bd bg-st-neutral-bg text-st-neutral-fg')}
    >
      {mine ? 'YOUR STEP' : task.role_label.toUpperCase()}
    </span>
  );
}

/** Same-page step with no drawer bound: scroll to the section marked `data-step-anchor` containing the key. */
function sameRoute(href: string, pathname: string) { return href.split('?')[0].replace(/\/+$/, '') === pathname.replace(/\/+$/, ''); }

function ActionButton({ k, label, href, actions, kind = 'primary', testId }: {
  k: string | null | undefined; label: string; href: string | null | undefined; actions: NextStepActions; kind?: 'primary' | 'secondary'; testId?: string;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  let bound = k ? actions[k] : undefined;
  if (!bound && k && href && sameRoute(href, pathname)) {
    // same screen: scroll to the section; none on this screen -> reload it with ?step= so it can open the matching drawer
    bound = () => { const el = anchorFor(k); if (el) focusAnchor(el); else navigate(stepHref(href, k)); };
  }
  if (bound) return <Button kind={kind} data-testid={testId} icon={<Ic icon={IconArrowRight} size={18} />} onClick={bound} className="w-full sm:w-auto">{label}</Button>;
  if (href) return <span data-testid={testId} className="contents"><ButtonLink to={stepHref(href, k)} kind={kind} icon={<Ic icon={IconArrowRight} size={18} />} className="w-full sm:w-auto">{label}</ButtonLink></span>;
  return null;
}

function PrimaryAction({ task, actions }: { task: NextStepTask; actions: NextStepActions }) {
  if (task.viewer_can_act) return <ActionButton k={task.key} label={task.label} href={task.href} actions={actions} testId="next-step-action" />;
  return (
    <p className="flex items-center gap-[6px] text-[13px] leading-[18px] text-fg-2" data-testid="next-step-waiting">
      <Ic icon={IconClock} size={16} /> Waiting for {task.role_label}.
    </p>
  );
}

function BlockerBox({ task, actions }: { task: NextStepTask; actions: NextStepActions }) {
  const b = task.blocker!;
  return (
    <div role="alert" data-testid="next-step-blocker" className="flex w-full flex-col gap-[8px] rounded-t-alert border border-st-blocked-bd bg-st-blocked-bg px-[14px] py-[12px] text-st-blocked-fg">
      <p className="flex items-start gap-[8px] text-[14px] font-medium leading-[20px]">
        <span className="mt-[1px] shrink-0"><Ic icon={IconLock} size={18} /></span>
        <span>Blocked: {b.reason}</span>
      </p>
      <p className="pl-[26px] text-[14px] leading-[20px]">
        <span className="font-semibold">To unblock: </span>{b.fix}
        {!b.viewer_can_fix && b.fix_role_label && <span className="text-fg-2"> ({b.fix_role_label} does this.)</span>}
      </p>
      {b.viewer_can_fix && (b.fix_key || b.fix_href) && (
        <div className="pl-[26px]">
          <ActionButton k={b.fix_key} label={b.fix_label ?? 'Fix it'} href={b.fix_href} actions={actions} testId="next-step-fix" />
        </div>
      )}
    </div>
  );
}

/** The step can be done now, but a later step will be refused because of it (e.g. authorising part of a quote: the invoice). */
function WarningBox({ task, actions }: { task: NextStepTask; actions: NextStepActions }) {
  const w = task.warning!;
  return (
    <div role="status" data-testid="next-step-warning" className="flex w-full flex-col gap-[8px] rounded-t-alert border border-warn-border bg-warn-bg px-[14px] py-[12px] text-warn-fg">
      <p className="flex items-start gap-[8px] text-[14px] font-medium leading-[20px]">
        <span className="mt-[1px] shrink-0"><Ic icon={IconAlertTriangle} size={18} /></span>
        <span>Heads up: {w.reason}</span>
      </p>
      <p className="pl-[26px] text-[14px] leading-[20px]">
        <span className="font-semibold">To avoid it: </span>{w.fix}
        {!w.viewer_can_fix && w.fix_role_label && <span className="text-fg-2"> ({w.fix_role_label} does this.)</span>}
      </p>
      {w.viewer_can_fix && (w.fix_key || w.fix_href) && (
        <div className="pl-[26px]">
          <ActionButton k={w.fix_key} label={w.fix_label ?? 'Fix it'} href={w.fix_href} actions={actions} kind="secondary" testId="next-step-warning-fix" />
        </div>
      )}
    </div>
  );
}

function AlsoRow({ task, actions }: { task: NextStepTask; actions: NextStepActions }) {
  return (
    <div className="flex w-full flex-wrap items-center gap-x-[10px] gap-y-[6px]" data-testid="next-step-also">
      {task.blocker ? <span className="text-st-blocked-fg"><Ic icon={IconAlertTriangle} size={16} /></span> : <span className="text-fg-2"><Ic icon={IconCircleDashed} size={16} /></span>}
      <span className="min-w-0 flex-1 text-[14px] leading-[20px] text-fg">
        {task.title}
        <span className="text-fg-2"> · {task.viewer_can_act ? 'you' : task.role_label}</span>
        {task.blocker && <span className="block text-[13px] text-st-blocked-fg">Blocked: {task.blocker.reason} {task.blocker.fix}</span>}
        {!task.blocker && task.warning && <span className="block text-[13px] text-warn-fg" data-testid="next-step-also-warning">Heads up: {task.warning.reason} {task.warning.fix}</span>}
      </span>
      {task.viewer_can_act && <ActionButton k={task.key} label={task.label} href={task.href} actions={actions} kind="secondary" />}
    </div>
  );
}

const DOT: Record<string, string> = {
  done: 'bg-st-success-fg border-st-success-fg', current: 'bg-accent border-accent', blocked: 'bg-st-blocked-fg border-st-blocked-fg',
  pending: 'bg-transparent border-line-strong', skipped: 'bg-transparent border-line',
};

function Stepper({ steps }: { steps: NextStep['steps'] }) {
  const shown = steps.filter((s) => s.state !== 'skipped');
  return (
    <ol aria-label="Progress" className="flex w-full flex-wrap items-center gap-x-[6px] gap-y-[8px] border-t border-line pt-[12px]" data-testid="next-step-steps">
      {shown.map((s, i) => (
        <li key={s.key} data-state={s.state} className="flex items-center gap-[6px]">
          <span className={cx('h-[10px] w-[10px] shrink-0 rounded-full border-2', DOT[s.state])} aria-hidden />
          <span className={cx('whitespace-nowrap text-[12px] leading-[16px]',
            s.state === 'current' ? 'font-semibold text-fg' : s.state === 'blocked' ? 'font-semibold text-st-blocked-fg' : s.state === 'done' ? 'text-fg-2' : 'text-fg-muted')}>
            {s.label}{s.state === 'blocked' ? ' (blocked)' : ''}
          </span>
          {i < shown.length - 1 && <span className="mx-[2px] h-px w-[12px] bg-line" aria-hidden />}
        </li>
      ))}
    </ol>
  );
}
