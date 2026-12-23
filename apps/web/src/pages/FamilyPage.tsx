import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, KeyRound, Lock, LogOut, MoreHorizontal, Pencil, Plus, UserCheck, UserX } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import {
  ConfirmAccountDialog,
  CreateAccountDialog,
  EditAccountDialog,
  PinHandoffDialog,
  ResetPinDialog,
  type ConfirmRequest,
  type PinHandoff,
} from '@/components/family/FamilyDialogs';
import { Avatar } from '@/components/ui/avatar';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { api, apiErrorMessage } from '@/lib/api';
import { pluralize, ROLE_META } from '@/lib/journal';
import { queryKeys } from '@/lib/query-client';
import type { Account, Role } from '@/types/api';

function roleBadgeVariant(role: Role): NonNullable<BadgeProps['variant']> {
  if (role === 'ADMIN') return 'ochre';
  if (role === 'TRAVELER') return 'sage';
  return 'secondary';
}

export default function FamilyPage() {
  const { user, refreshUser, logout } = useAuth();

  const [createOpen, setCreateOpen] = useState(false);
  const [editAccount, setEditAccount] = useState<Account | null>(null);
  const [resetAccount, setResetAccount] = useState<Account | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [handoff, setHandoff] = useState<PinHandoff | null>(null);

  const accountsQuery = useQuery({
    queryKey: queryKeys.family(),
    queryFn: () => api.get<Account[]>('/admin/users'),
  });
  const accounts = accountsQuery.data ?? [];
  const activeCount = accounts.filter((account) => account.isActive).length;

  function handleCloseHandoff() {
    const shouldSignOut = Boolean(handoff?.signedOutSelf);
    setHandoff(null);
    if (shouldSignOut) void logout();
  }

  return (
    <div className="mx-auto w-full max-w-[1160px] px-5 pb-10 pt-7 sm:px-8 sm:pt-9 lg:px-10 lg:pt-12 xl:px-14">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl">
          <p className="text-[11px] font-semibold uppercase tracking-[0.19em] text-[#a7783f]">Admin · Family members</p>
          <h1 className="mt-3 text-balance font-display text-[38px] font-medium leading-[1.02] tracking-[-0.026em] text-foreground sm:text-[46px]">
            The people in this journal.
          </h1>
          <p className="mt-3.5 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
            Invite family, choose what each person can do, and keep sign-in details safe. There is no public sign-up.
          </p>
        </div>
        <Button size="lg" onClick={() => setCreateOpen(true)} className="shrink-0 self-start sm:self-auto">
          <Plus aria-hidden="true" />
          Add family member
        </Button>
      </header>

      <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-y border-border py-3.5 text-[12.5px] text-muted-foreground">
        <span>
          <strong className="font-semibold text-foreground">{accounts.length}</strong> {accounts.length === 1 ? 'member' : 'members'}
        </span>
        <span aria-hidden="true" className="text-border">·</span>
        <span>
          <strong className="font-semibold text-foreground">{activeCount}</strong> active
        </span>
        <span aria-hidden="true" className="text-border">·</span>
        <span className="inline-flex items-center gap-1.5">
          <Lock className="size-3.5 text-[#a7783f]" aria-hidden="true" />
          Only admins can see this page
        </span>
      </div>

      <section aria-label="Family accounts" className="mt-6 overflow-hidden rounded-2xl border border-border bg-card/65">
        <div className="hidden grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)_130px_160px_44px] items-center gap-4 border-b border-border bg-background/45 px-5 py-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground lg:grid">
          <span>Member</span>
          <span>Relationship</span>
          <span>Role</span>
          <span>Status</span>
          <span className="sr-only">Actions</span>
        </div>

        {accountsQuery.isPending && (
          <ul aria-label="Loading family members" className="divide-y divide-border">
            {[0, 1, 2].map((item) => (
              <li key={item} className="flex items-center gap-3.5 px-5 py-4">
                <Skeleton className="size-10 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-24" />
                </div>
                <Skeleton className="hidden h-6 w-24 rounded-full sm:block" />
                <Skeleton className="hidden h-6 w-20 rounded-full md:block" />
              </li>
            ))}
          </ul>
        )}

        {accountsQuery.isError && (
          <div role="alert" className="flex flex-col items-start gap-4 px-5 py-8 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-[#f4e2dc] text-destructive">
                <CircleAlert className="size-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="font-display text-[22px] font-semibold leading-tight text-foreground">We could not load the family list.</h2>
                <p className="mt-1 text-sm text-muted-foreground">{apiErrorMessage(accountsQuery.error)}</p>
              </div>
            </div>
            <Button variant="outline" onClick={() => void accountsQuery.refetch()}>
              Try again
            </Button>
          </div>
        )}

        {accountsQuery.data && accounts.length === 0 && (
          <div className="px-6 py-12 text-center">
            <h2 className="font-display text-[24px] font-semibold text-foreground">No family members yet.</h2>
            <p className="mt-2 text-sm text-muted-foreground">Add the first account to get the journal started.</p>
          </div>
        )}

        {accountsQuery.data && accounts.length > 0 && (
          <ul className="divide-y divide-border">
            {accounts.map((account) => {
              const isSelf = account.id === user?.id;
              const meta = ROLE_META[account.role];
              const sessionLabel = account.isActive
                ? account.activeSessions > 0
                  ? pluralize(account.activeSessions, 'active session')
                  : 'No active sessions'
                : 'Signed out everywhere';
              return (
                <li
                  key={account.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)_130px_160px_44px] lg:gap-4"
                >
                  <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-3.5">
                    <Avatar name={account.fullName} seed={account.id} size="md" src={account.avatarUrl} />
                    <div className="min-w-0">
                      <p className="truncate text-[14.5px] font-semibold leading-snug text-foreground">
                        {account.fullName}
                        {isSelf && <span className="ml-1.5 text-[11px] font-medium text-muted-foreground">(you)</span>}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[12px] text-muted-foreground">@{account.username}</p>
                    </div>
                  </div>

                  <div className="col-span-2 row-start-2 flex flex-wrap items-center gap-x-5 gap-y-2.5 lg:contents">
                    <span className="text-[13.5px] text-foreground/80 lg:col-start-2">{account.relationship}</span>
                    <span className="lg:col-start-3">
                      <Badge variant={roleBadgeVariant(account.role)}>{meta.label}</Badge>
                    </span>
                    <div className="lg:col-start-4">
                      <p className="flex items-center gap-2 text-[13.5px] font-medium text-foreground/85">
                        <span
                          aria-hidden="true"
                          className={
                            account.isActive
                              ? 'size-2 rounded-full bg-[#4d8a69] ring-2 ring-[#d8e7dc]'
                              : 'size-2 rounded-full bg-[#b3aca0] ring-2 ring-[#eae5dc]'
                          }
                        />
                        {account.isActive ? 'Active' : 'Disabled'}
                      </p>
                      <p className="mt-1 text-[11.5px] leading-snug text-muted-foreground">{sessionLabel}</p>
                    </div>
                  </div>

                  <div className="col-start-2 row-start-1 flex justify-end lg:col-start-5 lg:row-start-1">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="size-10 rounded-lg sm:size-9"
                          aria-label={`Actions for ${account.fullName}`}
                        >
                          <MoreHorizontal aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56">
                        <DropdownMenuLabel>Manage account</DropdownMenuLabel>
                        <DropdownMenuItem onSelect={() => setEditAccount(account)}>
                          <Pencil aria-hidden="true" />
                          Edit details
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setResetAccount(account)}>
                          <KeyRound aria-hidden="true" />
                          Reset PIN
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem destructive onSelect={() => setConfirmRequest({ action: 'revoke', account })}>
                          <LogOut aria-hidden="true" />
                          {isSelf ? 'Sign out everywhere' : 'Revoke sessions'}
                        </DropdownMenuItem>
                        {!isSelf &&
                          (account.isActive ? (
                            <DropdownMenuItem destructive onSelect={() => setConfirmRequest({ action: 'disable', account })}>
                              <UserX aria-hidden="true" />
                              Disable account
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem onSelect={() => setConfirmRequest({ action: 'reactivate', account })}>
                              <UserCheck aria-hidden="true" />
                              Reactivate account
                            </DropdownMenuItem>
                          ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <p className="mt-5 max-w-3xl text-[12.5px] leading-relaxed text-muted-foreground">
        PINs are stored only as Argon2id hashes and are never shown again after handoff. Role changes, PIN resets, and disabled
        accounts sign out that member everywhere immediately.
      </p>

      <CreateAccountDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(account, pin) => {
          setCreateOpen(false);
          setHandoff({ mode: 'created', fullName: account.fullName, username: account.username, pin });
        }}
      />

      <EditAccountDialog
        account={editAccount}
        currentUserId={user?.id}
        onOpenChange={(open) => !open && setEditAccount(null)}
        onSaved={(account) => {
          setEditAccount(null);
          if (account.id === user?.id) void refreshUser().catch(() => undefined);
        }}
      />

      <ResetPinDialog
        account={resetAccount}
        isSelf={Boolean(resetAccount && resetAccount.id === user?.id)}
        onOpenChange={(open) => !open && setResetAccount(null)}
        onReset={(account, pin) => {
          setResetAccount(null);
          setHandoff({
            mode: 'reset',
            fullName: account.fullName,
            username: account.username,
            pin,
            signedOutSelf: account.id === user?.id,
          });
        }}
      />

      <ConfirmAccountDialog request={confirmRequest} currentUserId={user?.id} onClose={() => setConfirmRequest(null)} />

      <PinHandoffDialog handoff={handoff} onClose={handleCloseHandoff} />
    </div>
  );
}
