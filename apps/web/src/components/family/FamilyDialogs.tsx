import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, CircleAlert, Copy, KeyRound, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthProvider';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { api, apiErrorMessage } from '@/lib/api';
import { ROLE_META, ROLE_ORDER } from '@/lib/journal';
import { queryKeys } from '@/lib/query-client';
import { cn } from '@/lib/utils';
import type { Account, Role } from '@/types/api';

const ROLE_VALUES = z.enum(['ADMIN', 'TRAVELER', 'FAMILY_VIEWER'], { message: 'Choose a role.' });

const usernameRule = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Username must be at least 3 characters.')
  .max(24, 'Username must be 24 characters or fewer.')
  .regex(/^[a-z0-9][a-z0-9._-]{2,23}$/, 'Use 3–24 lowercase letters, numbers, dots, dashes, or underscores. Start with a letter or number.');

const newPinRule = z.string().regex(/^\d{4,12}$/, 'PIN must be 4 to 12 digits.');

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-[13px] text-destructive">
      {message}
    </p>
  );
}

function FormAlert({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-xl border border-[#e7c4bb] bg-[#fbf0ed] px-3.5 py-3 text-[13px] leading-relaxed text-[#863426]"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Create account                                                      */
/* ------------------------------------------------------------------ */

const createSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter their full name (at least 2 characters).').max(80, 'Keep the name to 80 characters or fewer.'),
    username: usernameRule,
    relationship: z
      .string()
      .trim()
      .min(2, 'Tell us how they are related (for example, Daughter).')
      .max(60, 'Keep the relationship to 60 characters or fewer.'),
    role: ROLE_VALUES,
    pin: newPinRule,
    confirmPin: z.string().min(1, 'Type the PIN again.'),
  })
  .refine((values) => values.pin === values.confirmPin, {
    path: ['confirmPin'],
    message: 'The PINs do not match.',
  });

type CreateValues = z.infer<typeof createSchema>;

export function CreateAccountDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (account: Account, pin: string) => void;
}) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const pinRef = useRef('');

  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<CreateValues>({
    resolver: zodResolver(createSchema),
    defaultValues: {
      fullName: '',
      username: '',
      relationship: '',
      role: 'TRAVELER',
      pin: '',
      confirmPin: '',
    },
  });

  const role = watch('role');

  function closeAndReset() {
    reset();
    setServerError(null);
    pinRef.current = '';
  }

  const mutation = useMutation({
    mutationFn: (values: CreateValues) =>
      api.post<Account>('/admin/users', {
        fullName: values.fullName.trim(),
        username: values.username.trim().toLowerCase(),
        relationship: values.relationship.trim(),
        role: values.role,
        pin: values.pin,
      }),
    onSuccess: async (account) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.family() });
      const pin = pinRef.current;
      closeAndReset();
      onCreated(account, pin);
    },
    onError: (error) => setServerError(apiErrorMessage(error)),
  });

  const onSubmit = handleSubmit((values) => {
    setServerError(null);
    pinRef.current = values.pin;
    mutation.mutate(values);
  });

  function handleOpenChange(next: boolean) {
    if (mutation.isPending) return;
    if (!next) closeAndReset();
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl">
        <form onSubmit={onSubmit} noValidate className="grid gap-5">
          <DialogHeader>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#a7783f]">Family members</p>
            <DialogTitle>Add a family member</DialogTitle>
            <DialogDescription>Create a private sign-in for someone you trust. Only admins can add accounts.</DialogDescription>
          </DialogHeader>

          {serverError && <FormAlert>{serverError}</FormAlert>}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="create-full-name">Full name</Label>
              <Input
                id="create-full-name"
                placeholder="Maya Sunday"
                autoComplete="off"
                aria-invalid={errors.fullName ? true : undefined}
                aria-describedby={errors.fullName ? 'create-full-name-error' : undefined}
                {...register('fullName')}
              />
              <FieldError id="create-full-name-error" message={errors.fullName?.message} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="create-username">Username</Label>
              <Input
                id="create-username"
                placeholder="maya"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={errors.username ? true : undefined}
                aria-describedby={errors.username ? 'create-username-error' : undefined}
                {...register('username')}
              />
              <FieldError id="create-username-error" message={errors.username?.message} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="create-relationship">Relationship</Label>
              <Input
                id="create-relationship"
                placeholder="Daughter"
                autoComplete="off"
                aria-invalid={errors.relationship ? true : undefined}
                aria-describedby={errors.relationship ? 'create-relationship-error' : undefined}
                {...register('relationship')}
              />
              <FieldError id="create-relationship-error" message={errors.relationship?.message} />
            </div>

            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="create-role">Role</Label>
              <Controller
                control={control}
                name="role"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={(value) => field.onChange(value as Role)}>
                    <SelectTrigger id="create-role" aria-label="Role" aria-invalid={errors.role ? true : undefined}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ROLE_ORDER.map((roleOption) => (
                        <SelectItem key={roleOption} value={roleOption}>
                          {ROLE_META[roleOption].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <p className="text-xs leading-relaxed text-muted-foreground">{ROLE_META[role].summary}</p>
              <FieldError id="create-role-error" message={errors.role?.message} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="create-pin">Initial PIN</Label>
              <Input
                id="create-pin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={12}
                placeholder="4 to 12 digits"
                className="tracking-[0.08em] placeholder:tracking-normal"
                aria-invalid={errors.pin ? true : undefined}
                aria-describedby={errors.pin ? 'create-pin-error' : 'create-pin-hint'}
                {...register('pin')}
              />
              <FieldError id="create-pin-error" message={errors.pin?.message} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="create-confirm-pin">Confirm PIN</Label>
              <Input
                id="create-confirm-pin"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={12}
                placeholder="Type it again"
                className="tracking-[0.08em] placeholder:tracking-normal"
                aria-invalid={errors.confirmPin ? true : undefined}
                aria-describedby={errors.confirmPin ? 'create-confirm-pin-error' : 'create-pin-hint'}
                {...register('confirmPin')}
              />
              <FieldError id="create-confirm-pin-error" message={errors.confirmPin?.message} />
            </div>
          </div>

          <p id="create-pin-hint" className="flex items-start gap-2 rounded-xl bg-secondary/60 px-3.5 py-2.5 text-xs leading-relaxed text-secondary-foreground">
            <KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            You will see this PIN once after saving so you can hand it over privately. It is stored only as a secure hash.
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={mutation.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending && <Spinner />}
              {mutation.isPending ? 'Creating…' : 'Create account'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Edit account                                                        */
/* ------------------------------------------------------------------ */

const editSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter their full name (at least 2 characters).').max(80, 'Keep the name to 80 characters or fewer.'),
  username: usernameRule,
  relationship: z
    .string()
    .trim()
    .min(2, 'Tell us how they are related (for example, Daughter).')
    .max(60, 'Keep the relationship to 60 characters or fewer.'),
  role: ROLE_VALUES,
});

type EditValues = z.infer<typeof editSchema>;

export function EditAccountDialog({
  account,
  currentUserId,
  onOpenChange,
  onSaved,
}: {
  account: Account | null;
  currentUserId: string | undefined;
  onOpenChange: (open: boolean) => void;
  onSaved: (account: Account) => void;
}) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const isSelf = Boolean(account && account.id === currentUserId);

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<EditValues>({
    resolver: zodResolver(editSchema),
    defaultValues: { fullName: '', username: '', relationship: '', role: 'TRAVELER' },
  });

  useEffect(() => {
    if (account) {
      reset({ fullName: account.fullName, username: account.username, relationship: account.relationship, role: account.role });
      setServerError(null);
    }
  }, [account, reset]);

  const mutation = useMutation({
    mutationFn: (values: EditValues) => {
      if (!account) throw new Error('No account selected.');
      return api.patch<Account>(`/admin/users/${account.id}`, {
        fullName: values.fullName.trim(),
        username: values.username.trim().toLowerCase(),
        relationship: values.relationship.trim(),
        ...(isSelf ? {} : { role: values.role }),
      });
    },
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.family() });
      toast.success('Account details updated.');
      reset();
      onSaved(updated);
    },
    onError: (error) => setServerError(apiErrorMessage(error)),
  });

  const onSubmit = handleSubmit((values) => {
    setServerError(null);
    mutation.mutate(values);
  });

  function handleOpenChange(next: boolean) {
    if (mutation.isPending) return;
    if (!next) {
      reset();
      setServerError(null);
    }
    onOpenChange(next);
  }

  return (
    <Dialog open={Boolean(account)} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl">
        <form onSubmit={onSubmit} noValidate className="grid gap-5">
          <DialogHeader>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#a7783f]">Account details</p>
            <DialogTitle>Edit {account?.fullName ?? 'family member'}</DialogTitle>
            <DialogDescription>Update their name, username, relationship, or role.</DialogDescription>
          </DialogHeader>

          {serverError && <FormAlert>{serverError}</FormAlert>}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="edit-full-name">Full name</Label>
              <Input
                id="edit-full-name"
                autoComplete="off"
                aria-invalid={errors.fullName ? true : undefined}
                aria-describedby={errors.fullName ? 'edit-full-name-error' : undefined}
                {...register('fullName')}
              />
              <FieldError id="edit-full-name-error" message={errors.fullName?.message} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-username">Username</Label>
              <Input
                id="edit-username"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={errors.username ? true : undefined}
                aria-describedby={errors.username ? 'edit-username-error' : undefined}
                {...register('username')}
              />
              <FieldError id="edit-username-error" message={errors.username?.message} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-relationship">Relationship</Label>
              <Input
                id="edit-relationship"
                autoComplete="off"
                aria-invalid={errors.relationship ? true : undefined}
                aria-describedby={errors.relationship ? 'edit-relationship-error' : undefined}
                {...register('relationship')}
              />
              <FieldError id="edit-relationship-error" message={errors.relationship?.message} />
            </div>

            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="edit-role">Role</Label>
              <Controller
                control={control}
                name="role"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={(value) => field.onChange(value as Role)} disabled={isSelf}>
                    <SelectTrigger id="edit-role" aria-label="Role" disabled={isSelf}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ROLE_ORDER.map((roleOption) => (
                        <SelectItem key={roleOption} value={roleOption}>
                          {ROLE_META[roleOption].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <p className="text-xs leading-relaxed text-muted-foreground">
                {isSelf
                  ? 'You cannot change your own role. Ask another administrator.'
                  : 'Changing a role signs this member out of every device.'}
              </p>
              <FieldError id="edit-role-error" message={errors.role?.message} />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={mutation.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending && <Spinner />}
              {mutation.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Reset PIN                                                           */
/* ------------------------------------------------------------------ */

const resetSchema = z
  .object({
    pin: newPinRule,
    confirmPin: z.string().min(1, 'Type the new PIN again.'),
  })
  .refine((values) => values.pin === values.confirmPin, {
    path: ['confirmPin'],
    message: 'The PINs do not match.',
  });

type ResetValues = z.infer<typeof resetSchema>;

export function ResetPinDialog({
  account,
  isSelf,
  onOpenChange,
  onReset,
}: {
  account: Account | null;
  isSelf: boolean;
  onOpenChange: (open: boolean) => void;
  onReset: (account: Account, pin: string) => void;
}) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const pinRef = useRef('');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ResetValues>({
    resolver: zodResolver(resetSchema),
    defaultValues: { pin: '', confirmPin: '' },
  });

  useEffect(() => {
    if (account) {
      reset({ pin: '', confirmPin: '' });
      setServerError(null);
      pinRef.current = '';
    }
  }, [account, reset]);

  const mutation = useMutation({
    mutationFn: (values: ResetValues) => {
      if (!account) throw new Error('No account selected.');
      return api.post<{ success: true }>(`/admin/users/${account.id}/reset-pin`, { pin: values.pin });
    },
    onSuccess: async () => {
      if (!account) return;
      await queryClient.invalidateQueries({ queryKey: queryKeys.family() });
      const pin = pinRef.current;
      reset();
      setServerError(null);
      onReset(account, pin);
    },
    onError: (error) => setServerError(apiErrorMessage(error)),
  });

  const onSubmit = handleSubmit((values) => {
    setServerError(null);
    pinRef.current = values.pin;
    mutation.mutate(values);
  });

  function handleOpenChange(next: boolean) {
    if (mutation.isPending) return;
    if (!next) {
      reset();
      setServerError(null);
    }
    onOpenChange(next);
  }

  return (
    <Dialog open={Boolean(account)} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={onSubmit} noValidate className="grid gap-5">
          <DialogHeader>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#a7783f]">Account security</p>
            <DialogTitle>Reset PIN for {account?.fullName ?? 'family member'}</DialogTitle>
            <DialogDescription>
              Set a new PIN for <span className="font-medium text-foreground/80">{account?.username}</span>. Their old PIN stops
              working and every active session is signed out immediately.
            </DialogDescription>
          </DialogHeader>

          {serverError && <FormAlert>{serverError}</FormAlert>}

          {isSelf && (
            <p className="flex items-start gap-2.5 rounded-xl border border-[#ecd7b6] bg-[#fbf4e8] px-3.5 py-3 text-xs leading-relaxed text-[#735425]">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              This is your own account. After you close the PIN handoff, you will be signed out and need to sign in again with
              the new PIN.
            </p>
          )}

          <div className="space-y-2">
            <Label htmlFor="reset-pin">New PIN</Label>
            <Input
              id="reset-pin"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={12}
              placeholder="4 to 12 digits"
              className="tracking-[0.08em] placeholder:tracking-normal"
              aria-invalid={errors.pin ? true : undefined}
              aria-describedby={errors.pin ? 'reset-pin-error' : undefined}
              {...register('pin')}
            />
            <FieldError id="reset-pin-error" message={errors.pin?.message} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="reset-confirm-pin">Confirm new PIN</Label>
            <Input
              id="reset-confirm-pin"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={12}
              placeholder="Type it again"
              className="tracking-[0.08em] placeholder:tracking-normal"
              aria-invalid={errors.confirmPin ? true : undefined}
              aria-describedby={errors.confirmPin ? 'reset-confirm-pin-error' : undefined}
              {...register('confirmPin')}
            />
            <FieldError id="reset-confirm-pin-error" message={errors.confirmPin?.message} />
          </div>

          <p className="text-xs leading-relaxed text-muted-foreground">
            You will see the new PIN once after saving. Share it privately and do not send it in a group chat.
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={mutation.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending && <Spinner />}
              {mutation.isPending ? 'Resetting…' : 'Reset PIN'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* One-time PIN handoff                                                */
/* ------------------------------------------------------------------ */

export interface PinHandoff {
  mode: 'created' | 'reset';
  fullName: string;
  username: string;
  pin: string;
  signedOutSelf?: boolean;
}

export function PinHandoffDialog({ handoff, onClose }: { handoff: PinHandoff | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [handoff]);

  const message = handoff
    ? `Sunday Trip Journal\nUsername: ${handoff.username}\nPIN: ${handoff.pin}\nSign in at the journal with these details. Keep this message private.`
    : '';

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      toast.success('Sign-in details copied.');
    } catch {
      toast.error('Copy did not work. Select the details and copy them by hand.');
    }
  }

  return (
    <Dialog open={Boolean(handoff)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
        className="max-w-md"
      >
        {handoff && (
          <>
            <DialogHeader>
              <span className="inline-flex size-11 items-center justify-center rounded-full bg-secondary text-primary">
                <KeyRound className="size-5" aria-hidden="true" />
              </span>
              <DialogTitle>{handoff.mode === 'created' ? 'Account created' : 'PIN reset'}</DialogTitle>
              <DialogDescription>
                Share these sign-in details with {handoff.fullName} privately. The PIN is shown once and cannot be looked up
                again later.
              </DialogDescription>
            </DialogHeader>

            <div className="rounded-xl border border-border bg-background/70 px-4 py-4">
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-[11px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Username</span>
                <span className="select-all font-mono text-[15px] font-medium text-foreground">{handoff.username}</span>
              </div>
              <div className="mt-3.5 flex items-baseline justify-between gap-4 border-t border-border/80 pt-3.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">PIN</span>
                <span className="select-all font-mono text-[22px] font-semibold tracking-[0.16em] text-foreground">{handoff.pin}</span>
              </div>
            </div>

            <p className="flex items-start gap-2.5 rounded-xl border border-[#ecd7b6] bg-[#fbf4e8] px-3.5 py-3 text-xs leading-relaxed text-[#735425]">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              Write it down or share it now. When you close this window, the journal will not show this PIN again.
            </p>

            <div className="grid gap-2">
              <Button type="button" variant="outline" onClick={() => void handleCopy()} className="w-full">
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {copied ? 'Copied' : 'Copy sign-in details'}
              </Button>
              <Button type="button" onClick={onClose} className="w-full">
                {handoff.signedOutSelf ? 'Continue to sign in' : 'I have shared it safely'}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ */
/* Confirmation for disable / reactivate / revoke sessions              */
/* ------------------------------------------------------------------ */

export type ConfirmAction = 'disable' | 'reactivate' | 'revoke';

export interface ConfirmRequest {
  action: ConfirmAction;
  account: Account;
}

export function ConfirmAccountDialog({
  request,
  currentUserId,
  onClose,
}: {
  request: ConfirmRequest | null;
  currentUserId: string | undefined;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { logout } = useAuth();

  const mutation = useMutation({
    mutationFn: async () => {
      if (!request) return;
      const { action, account } = request;
      if (action === 'disable') await api.post(`/admin/users/${account.id}/disable`);
      else if (action === 'reactivate') await api.post(`/admin/users/${account.id}/reactivate`);
      else await api.post(`/admin/users/${account.id}/revoke-sessions`);
    },
    onSuccess: async () => {
      if (!request) return;
      const { action, account } = request;
      const selfRevoke = action === 'revoke' && account.id === currentUserId;
      await queryClient.invalidateQueries({ queryKey: queryKeys.family() });
      onClose();
      if (action === 'disable') toast.success(`${account.fullName} can no longer sign in.`);
      else if (action === 'reactivate') toast.success(`${account.fullName} can sign in again.`);
      else if (selfRevoke) await logout();
      else toast.success(`${account.fullName} has been signed out everywhere.`);
    },
    onError: (error) => toast.error(apiErrorMessage(error)),
  });

  if (!request) return null;

  const { action, account } = request;
  const selfRevoke = action === 'revoke' && account.id === currentUserId;

  const copy =
    action === 'disable'
      ? {
          title: `Disable ${account.fullName}’s account?`,
          description:
            'They will be signed out everywhere immediately and cannot sign in again until you reactivate the account. Their entries stay in the journal.',
          confirm: 'Disable account',
          primaryAction: false,
        }
      : action === 'reactivate'
        ? {
            title: `Reactivate ${account.fullName}’s account?`,
            description: 'They will be able to sign in again with their existing PIN. Previous sessions stay signed out.',
            confirm: 'Reactivate account',
            primaryAction: true,
          }
        : {
            title: selfRevoke ? 'Sign yourself out everywhere?' : `Sign ${account.fullName} out everywhere?`,
            description: selfRevoke
              ? 'Every session ends now, including this one. You will need to sign in again with your PIN.'
              : 'All of their active sessions end immediately. They can sign in again with their PIN.',
            confirm: 'Sign out everywhere',
            primaryAction: false,
          };

  return (
    <AlertDialog open onOpenChange={(open) => !open && !mutation.isPending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          <AlertDialogDescription>{copy.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={mutation.isPending} onClick={() => onClose()}>
            Keep as is
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={mutation.isPending}
            className={cn(copy.primaryAction && 'bg-primary text-primary-foreground hover:bg-[#16392c]')}
            onClick={(event) => {
              event.preventDefault();
              mutation.mutate();
            }}
          >
            {mutation.isPending && <Spinner />}
            {mutation.isPending ? 'Working…' : copy.confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
