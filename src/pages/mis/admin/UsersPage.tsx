// SYSTEM_ADMIN · Users (migration 035; no Figma frame, kit build). Data: GET /admin/users (logins of the admin's own
// company: role, active flags, must-change flag, last reset, last sign-in; never password data).
// Reset password: POST /admin/users/:id/reset-password -> a temporary password shown ONCE in a drawer (copy button). The
// user must change it at the next sign-in and every session they had ends at once. Email delivery is not configured, so
// this is the only reset path. Not offered on your own row (use "Change password" in the user menu).
import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IconCopy, IconKey, IconUsers } from '@tabler/icons-react';
import { api } from '../../../api/endpoints';
import type { S } from '../../../api/types';
import { useMe } from '../../../auth/AuthProvider';
import { formatDateTime } from '../../../lib/format';
import {
  Badge, Button, Drawer, EmptyState, ErrorState, FormErrors, Ic, InlineAlert, PageContent, PageHeader, Pagination, SearchField,
  SkeletonRows, StateCard, TD, TH, THead, TR, TableCard, ToolbarCard, ToolbarSpacer, errorBody, useToast,
} from '../../../ui/desktop';
import { ConfirmInline } from './ConfirmInline';
import { useSortControl } from '../../../ui/desktop/listSort';

type UserRow = S<'AdminUserRow'>;
type ResetResult = S<'AdminPasswordResetResponse'>;
const GAP = 12;
const PAGE_SIZE = 25;

export function UsersPage() {
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<ResetResult | null>(null);
  const sortC = useSortControl('admin.users', { onChange: () => setPage(1) });
  useEffect(() => { const t = setTimeout(() => { setTerm(search.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [search]);
  const q = useQuery({
    queryKey: ['admin-users', term, page, sortC.sort],
    queryFn: () => api.adminUsers({ ...(term ? { search: term } : {}), page, page_size: PAGE_SIZE, sort: sortC.sort }),
    placeholderData: keepPreviousData,
  });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / PAGE_SIZE)) : 1;
  return (
    <>
      <PageHeader
        title="Users"
        meta="Sign-in accounts of your company · reset a forgotten password (the user sets their own at next sign-in)"
      />
      <PageContent>
        <ToolbarCard>
          <SearchField value={search} onChange={setSearch} placeholder="Search name, code, login ID or role" />
          <ToolbarSpacer />
          {q.data && <span className="text-[14px] leading-[20px] text-fg-2">{q.data.total} user{q.data.total === 1 ? '' : 's'}</span>}
          {sortC.control}
        </ToolbarCard>
        {q.isError ? <StateCard><ErrorState title="Couldn't load users" body={errorBody(q.error)} onRetry={() => q.refetch()} retrying={q.isFetching} /></StateCard> : (
          <TableCard fill>
            <THead gap={GAP}>
              <TH grow>User</TH><TH w={150}>Role</TH><TH w={170}>Last sign-in</TH><TH w={230}>Password</TH><TH w={170} />
            </THead>
            {q.isPending ? <SkeletonRows rows={8} widths={[240, 110, 140, 180, 120]} /> : q.data.rows.length === 0 ? (
              <div className="flex flex-1 items-center justify-center">
                <EmptyState icon={IconUsers} title={term ? 'No user matches' : 'No users'} body={term ? 'Try another name, code or login ID.' : 'No employee of this company has a sign-in account.'} />
              </div>
            ) : q.data.rows.map((u) => <UserLine key={u.employee_id} u={u} onReset={setResult} />)}
          </TableCard>
        )}
        {pages > 1 && <Pagination page={page} pages={pages} onChange={setPage} />}
      </PageContent>
      <TemporaryPasswordDrawer result={result} onClose={() => setResult(null)} />
    </>
  );
}

function UserLine({ u, onReset }: { u: UserRow; onReset: (r: ResetResult) => void }) {
  const me = useMe();
  const qc = useQueryClient();
  const [ask, setAsk] = useState(false);
  const self = u.employee_id === me.id;
  const reset = useMutation({
    mutationFn: () => api.adminResetPassword(u.employee_id),
    onSuccess: (r) => { setAsk(false); onReset(r); void qc.invalidateQueries({ queryKey: ['admin-users'] }); },
  });
  const inactive = !u.employee_active || !u.login_active;
  return (
    <div data-testid="user-row" className="flex w-full flex-col border-b border-line">
      <TR gap={GAP} className="border-b-0 hover:bg-transparent">
        <TD grow>
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-[14px] font-medium leading-[20px] text-fg">{u.full_name}{self && ' (you)'}</span>
            <span className="truncate text-[12px] leading-[16px] text-fg-2">
              <span className="font-mono">{u.login_id}</span>{u.login_id !== u.employee_code && <> · {u.employee_code}</>}
            </span>
          </div>
        </TD>
        <TD w={150} kind="small">{u.role_code}</TD>
        <TD w={170} kind="small">{u.last_login_at ? formatDateTime(u.last_login_at) : 'Never'}</TD>
        <TD w={230}>
          <div className="flex min-w-0 flex-col items-start gap-[4px]">
            {inactive ? <Badge tone="neutral" label="Inactive" />
              : u.must_change_password ? <Badge tone="progress" label="Must change at sign-in" />
                : <Badge tone="success" label="Set by user" />}
            {u.password_reset_at && (
              <span className="text-[12px] leading-[16px] text-fg-2">Reset {formatDateTime(u.password_reset_at)}{u.password_reset_by_name ? ` by ${u.password_reset_by_name}` : ''}</span>
            )}
          </div>
        </TD>
        <TD w={170} className="justify-end">
          {self ? <span className="text-[12px] leading-[16px] text-fg-2">Use Change password</span>
            : <Button kind="secondary" icon={<Ic icon={IconKey} size={18} />} onClick={() => setAsk(true)} disabled={reset.isPending}>Reset password</Button>}
        </TD>
      </TR>
      {ask && (
        <div className="px-[16px] pb-[12px]">
          <ConfirmInline
            text={`Reset the password of ${u.full_name}? They are signed out everywhere now and must set a new password with the temporary one you get next.`}
            confirmLabel="Reset password"
            danger
            busy={reset.isPending}
            onConfirm={() => reset.mutate()}
            onCancel={() => { setAsk(false); reset.reset(); }}
          />
        </div>
      )}
      {reset.error && <div className="px-[16px] pb-[12px]"><FormErrors error={reset.error} title="The server refused this" /></div>}
    </div>
  );
}

function TemporaryPasswordDrawer({ result, onClose }: { result: ResetResult | null; onClose: () => void }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  useEffect(() => { setCopied(false); }, [result]);
  const copy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.temporary_password);
      setCopied(true);
    } catch {
      toast({ tone: 'blocked', title: "Couldn't copy", body: 'Select the password and copy it by hand.' });
    }
  };
  return (
    <Drawer
      open={!!result}
      onClose={onClose}
      title="Temporary password"
      subtitle={result ? `${result.full_name} · ${result.login_id}` : undefined}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      {result && (
        <>
          <InlineAlert tone="progress" title="Shown only once">
            Give it to {result.full_name} privately. It is not stored and can't be shown again; if it is lost, reset again.
          </InlineAlert>
          <div className="flex w-full min-w-0 flex-wrap items-center gap-[12px] rounded-t-alert border border-line bg-subtle px-[16px] py-[14px]">
            <code data-testid="temporary-password" className="min-w-0 flex-1 select-all break-all font-mono text-[20px] leading-[28px] text-fg">
              {result.temporary_password}
            </code>
            <Button kind="secondary" icon={<Ic icon={IconCopy} size={18} />} onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>
          </div>
          <ul className="flex list-disc flex-col gap-[4px] pl-[20px] text-[14px] leading-[20px] text-fg-2">
            <li>They sign in with login ID <span className="font-mono">{result.login_id}</span> and this password, then must choose their own.</li>
            <li>{result.sessions_ended > 0 ? `${result.sessions_ended} open session${result.sessions_ended === 1 ? ' was' : 's were'} signed out.` : 'They had no open session.'} Older sign-ins stop working at once.</li>
          </ul>
        </>
      )}
    </Drawer>
  );
}
