import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  Camera,
  Check,
  CircleAlert,
  KeyRound,
  LogOut,
  ShieldCheck,
  Trash2,
  UserRound,
} from 'lucide-react';
import { toast } from 'sonner';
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
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { api, apiErrorMessage } from '@/lib/api';
import { ACCEPTED_IMAGE_TYPES, compressImage, MAX_SOURCE_IMAGE_BYTES } from '@/lib/images';
import { uploadFileWithProgress } from '@/lib/upload';
import { formatDateTime, formatFullDate, ROLE_META } from '@/lib/journal';
import { queryKeys } from '@/lib/query-client';
import type { Account, AuthPayload } from '@/types/api';

const usernameRule = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Username must be at least 3 characters.')
  .max(24, 'Username must be 24 characters or fewer.')
  .regex(/^[a-z0-9][a-z0-9._-]{2,23}$/, 'Use 3–24 lowercase letters, numbers, dots, dashes, or underscores. Start with a letter or number.');

const profileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Enter your full name (at least 2 characters).')
    .max(80, 'Keep your name to 80 characters or fewer.'),
  username: usernameRule,
  relationship: z
    .string()
    .trim()
    .min(2, 'Tell us how you are related (for example, Trip organizer).')
    .max(60, 'Keep the relationship to 60 characters or fewer.'),
});

type ProfileValues = z.infer<typeof profileSchema>;

const pinSchema = z
  .object({
    currentPin: z.string().regex(/^\d{4,12}$/, 'Enter your current PIN (4 to 12 digits).'),
    newPin: z.string().regex(/^\d{4,12}$/, 'New PIN must be 4 to 12 digits.'),
    confirmPin: z.string().min(1, 'Type the new PIN again.'),
  })
  .refine((values) => values.newPin === values.confirmPin, {
    path: ['confirmPin'],
    message: 'The PINs do not match.',
  })
  .refine((values) => values.newPin !== values.currentPin, {
    path: ['newPin'],
    message: 'Choose a PIN that is different from your current PIN.',
  });

type PinValues = z.infer<typeof pinSchema>;

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-[13px] text-destructive">
      {message}
    </p>
  );
}

function FormAlert({ children }: { children: React.ReactNode }) {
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

function SectionCard({
  eyebrow,
  title,
  description,
  children,
  labelledBy,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  children: React.ReactNode;
  labelledBy: string;
}) {
  return (
    <section aria-labelledby={labelledBy} className="rounded-2xl border border-border bg-card/70 p-6 sm:p-8">
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/80">{eyebrow}</p>
      <h2
        id={labelledBy}
        className="mt-2 font-display text-[27px] font-semibold leading-[1.1] tracking-[-0.016em] text-foreground sm:text-[30px]"
      >
        {title}
      </h2>
      {description && <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">{description}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Editable account (family administrator)                             */
/* ------------------------------------------------------------------ */

function AdminAccountPage() {
  const { user, refreshUser, applySession, logout } = useAuth();
  const queryClient = useQueryClient();
  const [signingOut, setSigningOut] = useState(false);

  const accountQuery = useQuery({
    queryKey: queryKeys.account(),
    queryFn: () => api.get<Account>('/account'),
  });

  const profileForm = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      fullName: user?.fullName ?? '',
      username: user?.username ?? '',
      relationship: user?.relationship ?? '',
    },
  });
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      profileForm.reset({
        fullName: user.fullName,
        username: user.username,
        relationship: user.relationship,
      });
    }
  }, [user, profileForm]);

  const profileMutation = useMutation({
    mutationFn: (values: ProfileValues) =>
      api.patch<Account>('/account', {
        fullName: values.fullName.trim(),
        username: values.username.trim().toLowerCase(),
        relationship: values.relationship.trim(),
      }),
    onSuccess: async (updated) => {
      setProfileError(null);
      queryClient.setQueryData(queryKeys.account(), updated);
      await refreshUser().catch(() => undefined);
      void queryClient.invalidateQueries({ queryKey: ['feed'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.filters() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.stats() });
      void queryClient.invalidateQueries({ queryKey: ['comments'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.family() });
      profileForm.reset({
        fullName: updated.fullName,
        username: updated.username,
        relationship: updated.relationship,
      });
      toast.success('Profile updated.');
    },
    onError: (error) => setProfileError(apiErrorMessage(error)),
  });

  function submitProfile(values: ProfileValues) {
    setProfileError(null);
    profileMutation.mutate(values);
  }

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<{ file: File; previewUrl: string } | null>(null);
  const [removePhotoOpen, setRemovePhotoOpen] = useState(false);

  useEffect(
    () => () => {
      if (selectedPhoto) URL.revokeObjectURL(selectedPhoto.previewUrl);
    },
    [selectedPhoto],
  );

  async function handlePhotoPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPhotoError(null);
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type as (typeof ACCEPTED_IMAGE_TYPES)[number])) {
      setPhotoError('Please choose a JPEG, PNG, or WebP photo.');
      return;
    }
    if (file.size > MAX_SOURCE_IMAGE_BYTES) {
      setPhotoError('Each photo must be 8 MB or smaller.');
      return;
    }
    try {
      const compressed = await compressImage(file);
      if (selectedPhoto) URL.revokeObjectURL(selectedPhoto.previewUrl);
      setSelectedPhoto({ file: compressed, previewUrl: URL.createObjectURL(compressed) });
    } catch (error) {
      setPhotoError(apiErrorMessage(error));
    }
  }

  function clearSelectedPhoto() {
    if (selectedPhoto) URL.revokeObjectURL(selectedPhoto.previewUrl);
    setSelectedPhoto(null);
  }

  const photoMutation = useMutation({
    mutationFn: () => {
      if (!selectedPhoto) throw new Error('Choose a photo first.');
      return uploadFileWithProgress<Account>('/account/avatar', selectedPhoto.file, () => undefined).promise;
    },
    onSuccess: async (updated) => {
      setPhotoError(null);
      clearSelectedPhoto();
      queryClient.setQueryData(queryKeys.account(), updated);
      await refreshUser().catch(() => undefined);
      void queryClient.invalidateQueries({ queryKey: ['feed'] });
      void queryClient.invalidateQueries({ queryKey: ['comments'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.family() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications() });
      toast.success('Profile photo updated.');
    },
    onError: (error) => setPhotoError(apiErrorMessage(error)),
  });

  const removePhotoMutation = useMutation({
    mutationFn: () => api.delete<Account>('/account/avatar'),
    onSuccess: async (updated) => {
      setRemovePhotoOpen(false);
      setPhotoError(null);
      queryClient.setQueryData(queryKeys.account(), updated);
      await refreshUser().catch(() => undefined);
      void queryClient.invalidateQueries({ queryKey: ['feed'] });
      void queryClient.invalidateQueries({ queryKey: ['comments'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.family() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications() });
      toast.success('Profile photo removed.');
    },
    onError: (error) => {
      setRemovePhotoOpen(false);
      setPhotoError(apiErrorMessage(error));
    },
  });

  const pinForm = useForm<PinValues>({
    resolver: zodResolver(pinSchema),
    defaultValues: { currentPin: '', newPin: '', confirmPin: '' },
  });
  const [pinError, setPinError] = useState<string | null>(null);
  const [pendingPin, setPendingPin] = useState<PinValues | null>(null);

  const pinMutation = useMutation({
    mutationFn: (values: PinValues) =>
      api.put<AuthPayload>('/account/pin', { currentPin: values.currentPin, newPin: values.newPin }),
    onSuccess: (payload) => {
      setPendingPin(null);
      setPinError(null);
      pinForm.reset();
      applySession(payload);
      toast.success('PIN updated. Other devices have been signed out.');
    },
    onError: (error) => {
      setPendingPin(null);
      setPinError(apiErrorMessage(error));
    },
  });

  function submitPin(values: PinValues) {
    setPinError(null);
    setPendingPin(values);
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  }

  if (!user) return null;

  const meta = ROLE_META[user.role];
  const badgeVariant = user.role === 'ADMIN' ? 'ochre' : user.role === 'TRAVELER' ? 'sage' : 'secondary';
  const account = accountQuery.data;
  const displayPhoto = selectedPhoto?.previewUrl ?? user.avatarUrl;

  return (
    <div className="mx-auto w-full max-w-[1080px] px-5 pb-10 pt-7 sm:px-8 sm:pt-9 lg:px-10 lg:pt-12 xl:px-14">
      <header className="max-w-2xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.19em] text-[#a7783f]">My account</p>
        <h1 className="mt-3 text-balance font-display text-[38px] font-medium leading-[1.02] tracking-[-0.026em] text-foreground sm:text-[46px]">
          Your corner of the journal.
        </h1>
        <p className="mt-3.5 text-[15px] leading-relaxed text-muted-foreground">
          Update your name, photo and sign-in PIN. Your role and account status stay protected.
        </p>
      </header>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-12">
        <div className="min-w-0 space-y-8">
          <SectionCard
            labelledBy="personal-information-heading"
            eyebrow="01 · Personal information"
            title="How the family sees you."
            description="This name, username and relationship appear on your entries, comments and family list."
          >
            <form onSubmit={profileForm.handleSubmit(submitProfile)} noValidate className="grid gap-5">
              {profileError && <FormAlert>{profileError}</FormAlert>}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="account-full-name">Full name</Label>
                  <Input
                    id="account-full-name"
                    autoComplete="name"
                    aria-invalid={profileForm.formState.errors.fullName ? true : undefined}
                    aria-describedby={profileForm.formState.errors.fullName ? 'account-full-name-error' : undefined}
                    {...profileForm.register('fullName')}
                  />
                  <FieldError
                    id="account-full-name-error"
                    message={profileForm.formState.errors.fullName?.message}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="account-username">Username</Label>
                  <Input
                    id="account-username"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-invalid={profileForm.formState.errors.username ? true : undefined}
                    aria-describedby={
                      profileForm.formState.errors.username ? 'account-username-error' : 'account-username-hint'
                    }
                    {...profileForm.register('username')}
                  />
                  <p id="account-username-hint" className="text-xs leading-relaxed text-muted-foreground">
                    Use this username to sign in. It must be unique.
                  </p>
                  <FieldError id="account-username-error" message={profileForm.formState.errors.username?.message} />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="account-relationship">Relationship</Label>
                  <Input
                    id="account-relationship"
                    autoComplete="off"
                    aria-invalid={profileForm.formState.errors.relationship ? true : undefined}
                    aria-describedby={
                      profileForm.formState.errors.relationship ? 'account-relationship-error' : undefined
                    }
                    {...profileForm.register('relationship')}
                  />
                  <FieldError
                    id="account-relationship-error"
                    message={profileForm.formState.errors.relationship?.message}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" disabled={profileMutation.isPending}>
                  {profileMutation.isPending && <Spinner />}
                  {profileMutation.isPending ? 'Saving…' : 'Save profile'}
                </Button>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Role, account status and deletion cannot be changed here.
                </p>
              </div>
            </form>
          </SectionCard>

          <SectionCard
            labelledBy="profile-photograph-heading"
            eyebrow="02 · Profile photograph"
            title="A face for your stories."
            description="JPEG, PNG or WebP, up to 8 MB. The photo is stored privately and shown only to your family."
          >
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <Avatar name={user.fullName} seed={user.id} size="xl" src={displayPhoto} />
              <div className="min-w-0 flex-1 space-y-3">
                {photoError && <FormAlert>{photoError}</FormAlert>}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPTED_IMAGE_TYPES.join(',')}
                  className="sr-only"
                  aria-label="Choose a profile photograph"
                  onChange={(event) => void handlePhotoPick(event)}
                />
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={photoMutation.isPending}
                  >
                    <Camera aria-hidden="true" />
                    {user.avatarUrl || selectedPhoto ? 'Choose another photo' : 'Choose photo'}
                  </Button>
                  {selectedPhoto && (
                    <>
                      <Button
                        type="button"
                        onClick={() => photoMutation.mutate()}
                        disabled={photoMutation.isPending}
                      >
                        {photoMutation.isPending && <Spinner />}
                        {photoMutation.isPending ? 'Uploading…' : 'Upload photo'}
                      </Button>
                      <Button type="button" variant="ghost" onClick={clearSelectedPhoto} disabled={photoMutation.isPending}>
                        Cancel
                      </Button>
                    </>
                  )}
                  {user.avatarUrl && !selectedPhoto && (
                    <Button
                      type="button"
                      variant="ghost"
                      className="text-destructive hover:bg-[#f4e5e0] hover:text-destructive"
                      onClick={() => setRemovePhotoOpen(true)}
                      disabled={removePhotoMutation.isPending}
                    >
                      {removePhotoMutation.isPending ? <Spinner /> : <Trash2 aria-hidden="true" />}
                      Remove photo
                    </Button>
                  )}
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {selectedPhoto
                    ? `Ready to upload: ${selectedPhoto.file.name}. Select “Upload photo” to save it.`
                    : 'A square photo looks best. Without a photo, your initials are shown.'}
                </p>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            labelledBy="login-credentials-heading"
            eyebrow="03 · Login credentials"
            title="Change your PIN."
            description="Confirm your current PIN first. After the change, every other device is signed out; this device stays signed in."
          >
            <form onSubmit={pinForm.handleSubmit(submitPin)} noValidate className="grid gap-5">
              {pinError && <FormAlert>{pinError}</FormAlert>}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="account-current-pin">Current PIN</Label>
                  <Input
                    id="account-current-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="current-password"
                    maxLength={12}
                    className="tracking-[0.08em] placeholder:tracking-normal sm:max-w-[240px]"
                    aria-invalid={pinForm.formState.errors.currentPin ? true : undefined}
                    aria-describedby={pinForm.formState.errors.currentPin ? 'account-current-pin-error' : undefined}
                    {...pinForm.register('currentPin')}
                  />
                  <FieldError
                    id="account-current-pin-error"
                    message={pinForm.formState.errors.currentPin?.message}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="account-new-pin">New PIN</Label>
                  <Input
                    id="account-new-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    maxLength={12}
                    placeholder="4 to 12 digits"
                    className="tracking-[0.08em] placeholder:tracking-normal"
                    aria-invalid={pinForm.formState.errors.newPin ? true : undefined}
                    aria-describedby={pinForm.formState.errors.newPin ? 'account-new-pin-error' : undefined}
                    {...pinForm.register('newPin')}
                  />
                  <FieldError id="account-new-pin-error" message={pinForm.formState.errors.newPin?.message} />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="account-confirm-pin">Confirm new PIN</Label>
                  <Input
                    id="account-confirm-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    maxLength={12}
                    placeholder="Type it again"
                    className="tracking-[0.08em] placeholder:tracking-normal"
                    aria-invalid={pinForm.formState.errors.confirmPin ? true : undefined}
                    aria-describedby={pinForm.formState.errors.confirmPin ? 'account-confirm-pin-error' : undefined}
                    {...pinForm.register('confirmPin')}
                  />
                  <FieldError id="account-confirm-pin-error" message={pinForm.formState.errors.confirmPin?.message} />
                </div>
              </div>

              <p className="flex items-start gap-2 rounded-xl bg-secondary/60 px-3.5 py-2.5 text-xs leading-relaxed text-secondary-foreground">
                <KeyRound className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                PINs are stored only as secure Argon2id hashes. Nobody can read your PIN, including other admins.
              </p>

              <div>
                <Button type="submit" disabled={pinMutation.isPending}>
                  {pinMutation.isPending && <Spinner />}
                  {pinMutation.isPending ? 'Updating…' : 'Change PIN'}
                </Button>
              </div>
            </form>
          </SectionCard>

          <SectionCard
            labelledBy="account-information-heading"
            eyebrow="04 · Account information"
            title="Your account at a glance."
            description="These details come from your account record. Contact another administrator if something needs to change here."
          >
            {accountQuery.isPending && (
              <div aria-label="Loading account information" className="grid gap-5 sm:grid-cols-2">
                {[0, 1, 2, 3].map((item) => (
                  <div key={item} className="space-y-2">
                    <Skeleton className="h-3 w-24" />
                    <Skeleton className="h-4 w-36" />
                  </div>
                ))}
              </div>
            )}

            {accountQuery.isError && (
              <div role="alert" className="flex flex-col items-start gap-2 rounded-xl border border-[#e5cbc3] bg-[#fbf3f0] px-4 py-3 text-[13px] text-[#863426]">
                <span className="flex items-start gap-2">
                  <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {apiErrorMessage(accountQuery.error)}
                </span>
                <Button variant="outline" size="sm" onClick={() => void accountQuery.refetch()}>
                  Try again
                </Button>
              </div>
            )}

            {account && (
              <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">Role</dt>
                  <dd className="mt-1.5 flex items-center gap-2 text-[14.5px] text-foreground">
                    <Badge variant={badgeVariant}>{ROLE_META[account.role].label}</Badge>
                    <LockNote />
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">Status</dt>
                  <dd className="mt-1.5 flex items-center gap-2 text-[14.5px] text-foreground">
                    <span
                      aria-hidden="true"
                      className={
                        account.isActive
                          ? 'size-2 rounded-full bg-[#4d8a69] ring-2 ring-[#d8e7dc]'
                          : 'size-2 rounded-full bg-[#b3aca0] ring-2 ring-[#eae5dc]'
                      }
                    />
                    {account.isActive ? 'Active' : 'Disabled'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">
                    Account created
                  </dt>
                  <dd className="mt-1.5 text-[14.5px] text-foreground">{formatFullDate(account.createdAt)}</dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">Username</dt>
                  <dd className="mt-1.5 font-mono text-[14.5px] text-foreground">{account.username}</dd>
                </div>
                <div>
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">
                    Last sign-in
                  </dt>
                  <dd className="mt-1.5 text-[14.5px] text-foreground">
                    {account.lastLoginAt ? formatDateTime(account.lastLoginAt) : 'Not recorded yet'}
                  </dd>
                </div>
              </dl>
            )}

            <div className="mt-8 border-t border-border pt-6">
              <Button variant="outline" onClick={() => void handleSignOut()} disabled={signingOut}>
                {signingOut ? <Spinner /> : <LogOut aria-hidden="true" />}
                {signingOut ? 'Signing out…' : 'Sign out'}
              </Button>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                On a shared family device? Sign out when you finish so the next person signs in with their own PIN.
              </p>
            </div>
          </SectionCard>
        </div>

        <aside className="min-w-0">
          <section aria-labelledby="role-heading" className="rounded-2xl border border-border bg-card/55 p-6 sm:p-7">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/80">Your role</p>
            <h2 id="role-heading" className="mt-2 font-display text-[28px] font-semibold leading-tight tracking-[-0.015em] text-foreground">
              {meta.label}
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{meta.summary}</p>

            <ul className="mt-6 space-y-3.5">
              {meta.permissions.map((permission) => (
                <li key={permission} className="flex items-start gap-3 text-[14px] leading-relaxed text-foreground/85">
                  <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-primary">
                    <Check className="size-3" strokeWidth={2.4} aria-hidden="true" />
                  </span>
                  {permission}
                </li>
              ))}
            </ul>

            <p className="mt-6 flex items-start gap-2.5 rounded-xl border border-[#e6dcc9] bg-[#faf6ec] px-3.5 py-3 text-xs leading-relaxed text-[#6b5730]">
              <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              For safety, you cannot change your own role, disable your account, or delete it from this page.
            </p>
          </section>
        </aside>
      </div>

      <AlertDialog open={pendingPin !== null} onOpenChange={(open) => !open && !pinMutation.isPending && setPendingPin(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Change your PIN?</AlertDialogTitle>
            <AlertDialogDescription>
              Your PIN changes right away. Every other device is signed out and must sign in again with the new PIN. This
              device stays signed in.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pinMutation.isPending}>Keep current PIN</AlertDialogCancel>
            <AlertDialogAction
              disabled={pinMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (pendingPin) pinMutation.mutate(pendingPin);
              }}
            >
              {pinMutation.isPending && <Spinner />}
              {pinMutation.isPending ? 'Updating…' : 'Change PIN'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={removePhotoOpen} onOpenChange={(open) => !removePhotoMutation.isPending && setRemovePhotoOpen(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove your profile photo?</AlertDialogTitle>
            <AlertDialogDescription>
              Your initials will show in place of the photo. You can upload a new photo at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removePhotoMutation.isPending}>Keep photo</AlertDialogCancel>
            <AlertDialogAction
              disabled={removePhotoMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                removePhotoMutation.mutate();
              }}
            >
              {removePhotoMutation.isPending && <Spinner />}
              {removePhotoMutation.isPending ? 'Removing…' : 'Remove photo'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function LockNote() {
  return (
    <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground">
      <UserRound className="size-3" aria-hidden="true" />
      Cannot be changed here
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Read-only account for travelers and family viewers                  */
/* ------------------------------------------------------------------ */

function ReadOnlyAccountPage() {
  const { user, logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  if (!user) return null;

  const meta = ROLE_META[user.role];
  const badgeVariant = user.role === 'ADMIN' ? 'ochre' : user.role === 'TRAVELER' ? 'sage' : 'secondary';

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1040px] px-5 pb-10 pt-7 sm:px-8 sm:pt-9 lg:px-10 lg:pt-12 xl:px-14">
      <header className="max-w-2xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.19em] text-[#a7783f]">My account</p>
        <h1 className="mt-3 text-balance font-display text-[38px] font-medium leading-[1.02] tracking-[-0.026em] text-foreground sm:text-[46px]">
          Your corner of the journal.
        </h1>
        <p className="mt-3.5 text-[15px] leading-relaxed text-muted-foreground">
          Your account details and what you can do here. Only a family admin can change them.
        </p>
      </header>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:gap-12">
        <section aria-labelledby="profile-heading" className="rounded-2xl border border-border bg-card/70 p-6 sm:p-8">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/80">Profile</p>
          <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-center">
            <Avatar name={user.fullName} seed={user.id} size="xl" src={user.avatarUrl} />
            <div className="min-w-0">
              <h2 id="profile-heading" className="font-display text-[32px] font-semibold leading-[1.08] tracking-[-0.016em] text-foreground sm:text-[36px]">
                {user.fullName}
              </h2>
              <p className="mt-1.5 text-[15px] text-muted-foreground">{user.relationship}</p>
              <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
                <Badge variant={badgeVariant}>{meta.label}</Badge>
                <span className="font-mono text-xs text-muted-foreground">@{user.username}</span>
              </div>
            </div>
          </div>

          <dl className="mt-8 grid gap-x-8 gap-y-5 border-t border-border pt-6 sm:grid-cols-2">
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">Username</dt>
              <dd className="mt-1.5 font-mono text-[14.5px] text-foreground">{user.username}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">Member since</dt>
              <dd className="mt-1.5 text-[14.5px] text-foreground">{formatFullDate(user.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">Relationship</dt>
              <dd className="mt-1.5 text-[14.5px] text-foreground">{user.relationship}</dd>
            </div>
            <div>
              <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/80">Role</dt>
              <dd className="mt-1.5 text-[14.5px] text-foreground">{meta.label}</dd>
            </div>
          </dl>

          <div className="mt-8 border-t border-border pt-6">
            <Button variant="outline" onClick={() => void handleSignOut()} disabled={signingOut}>
              {signingOut ? <Spinner /> : <LogOut aria-hidden="true" />}
              {signingOut ? 'Signing out…' : 'Sign out'}
            </Button>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              On a shared family device? Sign out when you finish so the next person signs in with their own PIN.
            </p>
          </div>
        </section>

        <aside>
          <section aria-labelledby="role-heading" className="rounded-2xl border border-border bg-card/55 p-6 sm:p-7">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/80">Your role</p>
            <h2 id="role-heading" className="mt-2 font-display text-[28px] font-semibold leading-tight tracking-[-0.015em] text-foreground">
              {meta.label}
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{meta.summary}</p>

            <ul className="mt-6 space-y-3.5">
              {meta.permissions.map((permission) => (
                <li key={permission} className="flex items-start gap-3 text-[14px] leading-relaxed text-foreground/85">
                  <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-secondary text-primary">
                    <Check className="size-3" strokeWidth={2.4} aria-hidden="true" />
                  </span>
                  {permission}
                </li>
              ))}
            </ul>
          </section>

          <p className="mt-5 px-1 text-xs leading-relaxed text-muted-foreground">
            Need a new PIN, a different name, or another role? Ask a family admin. For safety, you cannot change those details
            yourself.
          </p>
        </aside>
      </div>
    </div>
  );
}

export default function AccountPage() {
  const { user } = useAuth();
  if (!user) return null;
  return user.role === 'ADMIN' ? <AdminAccountPage /> : <ReadOnlyAccountPage />;
}
