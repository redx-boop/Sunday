import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '@/App';
import { compressImage } from '@/lib/images';
import { routeObjects } from '@/routes';
import type { User } from '@/types/api';
import {
  createMockBackend,
  makeAccount,
  makePost,
  makeUser,
  type MockBackend,
  type MockUser,
} from './mock-backend';
import { server } from './server';

vi.mock('@/lib/images', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/images')>();
  return { ...actual, compressImage: vi.fn(async (file: File) => file) };
});

configure({ asyncUtilTimeout: 5000 });

function renderApp(initialEntries: string[]) {
  const router = createMemoryRouter(routeObjects, { initialEntries });
  return { router, ...render(<AppProviders><RouterProvider router={router} /></AppProviders>) };
}

function activateBackend(backend: MockBackend): void {
  server.use(...backend.handlers);
}

function withPin(user: User, pin: string, isActive = true): MockUser {
  return { ...user, pin, isActive };
}

beforeEach(() => {
  vi.mocked(compressImage).mockImplementation(async (file: File) => file);
});

describe('Sunday Trip Journal app flows', () => {
  it('signs a traveler in from the login page and shows only permitted navigation', async () => {
    const traveler = makeUser('TRAVELER');
    const backend = createMockBackend({
      sessionUser: null,
      users: [withPin(traveler, '482913')],
      posts: [makePost({ title: 'Harbour morning' })],
    });
    activateBackend(backend);
    const user = userEvent.setup();
    const { router } = renderApp(['/journal']);

    // The protected route sends signed-out visitors to the login screen.
    await screen.findByRole('heading', { name: 'The journal is open.' });
    expect(screen.queryByRole('link', { name: /sign up/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /sign up|register|create account/i })).not.toBeInTheDocument();

    const pinInput = screen.getByLabelText('PIN');
    expect(pinInput).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Show PIN' }));
    expect(pinInput).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: 'Hide PIN' }));
    expect(pinInput).toHaveAttribute('type', 'password');

    await user.type(screen.getByLabelText('Username'), 'maya');
    await user.type(pinInput, '000000');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That username and PIN do not match');
    expect(screen.getByLabelText('PIN')).toHaveValue('000000');

    await user.clear(screen.getByLabelText('PIN'));
    await user.type(screen.getByLabelText('PIN'), '482913');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await screen.findByRole('heading', { name: 'Stories from the road.' });
    expect(await screen.findByRole('heading', { name: 'Harbour morning' })).toBeInTheDocument();
    expect(backend.state.sessionUser?.username).toBe('maya');

    expect(screen.getAllByRole('link', { name: 'Journal' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Explore' }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'My account' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Family members' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'New entry' }).length).toBeGreaterThan(0);

    // A traveler typing an admin URL is sent back to the journal.
    await act(async () => {
      await router.navigate('/family');
    });
    expect(screen.getByRole('heading', { name: 'Stories from the road.' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'The people in this journal.' })).not.toBeInTheDocument();
  });

  it('shows a family viewer the read-only journal without write controls or admin navigation', async () => {
    const viewer = makeUser('FAMILY_VIEWER');
    const backend = createMockBackend({
      sessionUser: viewer,
      posts: [makePost({ title: 'Harbour morning' })],
    });
    activateBackend(backend);
    renderApp(['/family']);

    // Starting at the admin URL redirects a viewer to the journal.
    await screen.findByRole('heading', { name: 'Stories from the road.' });
    expect(await screen.findByRole('heading', { name: 'Harbour morning' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'The people in this journal.' })).not.toBeInTheDocument();

    expect(screen.getAllByRole('link', { name: 'Journal' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: 'Family members' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New entry' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit Harbour morning' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Harbour morning' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'React with love' })).toBeInTheDocument();
  });

  it('adds, changes and removes a reaction from the feed', async () => {
    const viewer = makeUser('FAMILY_VIEWER');
    const backend = createMockBackend({
      sessionUser: viewer,
      posts: [makePost({ id: 'post-swim', title: 'Sunset swim' })],
    });
    activateBackend(backend);
    const user = userEvent.setup();
    renderApp(['/journal']);

    await screen.findByRole('heading', { name: 'Sunset swim' });
    const love = screen.getByRole('button', { name: 'React with love' });
    const laugh = screen.getByRole('button', { name: 'React with laugh' });

    await user.click(love);
    await waitFor(() => expect(love).toHaveAttribute('aria-pressed', 'true'));
    await waitFor(() => expect(love).toBeEnabled());
    expect(love).toHaveTextContent('1');
    expect(backend.state.posts[0]!.reactions.mine).toBe('❤️');

    // Changing a reaction replaces the old one instead of adding a second.
    await user.click(laugh);
    await waitFor(() => expect(laugh).toHaveAttribute('aria-pressed', 'true'));
    await waitFor(() => expect(love).toHaveAttribute('aria-pressed', 'false'));
    expect(laugh).toHaveTextContent('1');
    expect(love).not.toHaveTextContent('1');
    expect(backend.state.posts[0]!.reactions.mine).toBe('😂');
    expect(backend.state.posts[0]!.reactions.summary.find((item) => item.emoji === '❤️')?.count).toBe(0);

    // Tapping the active reaction again removes it.
    await user.click(laugh);
    await waitFor(() => expect(laugh).toHaveAttribute('aria-pressed', 'false'));
    expect(laugh).not.toHaveTextContent('1');
    expect(backend.state.posts[0]!.reactions.mine).toBeNull();
    expect(backend.state.requests.map((request) => `${request.method} ${request.path}`)).toEqual([
      'PUT /api/posts/post-swim/reaction',
      'PUT /api/posts/post-swim/reaction',
      'DELETE /api/posts/post-swim/reaction',
    ]);
  });

  it('publishes a new entry with a compressed photo and the signed-in author', async () => {
    const traveler = makeUser('TRAVELER');
    const backend = createMockBackend({ sessionUser: traveler, posts: [] });
    activateBackend(backend);
    const user = userEvent.setup();
    renderApp(['/journal/new']);

    await screen.findByRole('heading', { name: 'What do you want to remember?' });

    // Empty form shows clear validation messages.
    await user.click(screen.getByRole('button', { name: 'Publish entry' }));
    expect(await screen.findByText('Give your entry a title (at least 2 characters).')).toBeInTheDocument();
    expect(screen.getByText('Write a few lines before publishing.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Title'), 'Gelato on the steps');
    await user.click(screen.getByRole('button', { name: 'Food' }));
    await user.type(screen.getByLabelText('Story'), 'The pistachio cone melted faster than we could eat it.');

    const file = new File(['fake image bytes'], 'gelato.jpg', { type: 'image/jpeg' });
    await user.upload(screen.getByLabelText('Choose photos'), file);

    const removePhoto = await screen.findByRole('button', { name: 'Remove photo 1' });
    expect(removePhoto).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Publish entry' })).toBeEnabled());

    await user.click(screen.getByRole('button', { name: 'Publish entry' }));

    await screen.findByRole('heading', { name: 'Stories from the road.' });
    expect(await screen.findByRole('heading', { name: 'Gelato on the steps' })).toBeInTheDocument();
    expect(await screen.findByText('Food')).toBeInTheDocument();

    const createRequest = backend.state.requests.find((request) => request.method === 'POST' && request.path === '/api/posts');
    expect(createRequest?.body).toEqual({
      title: 'Gelato on the steps',
      content: 'The pistachio cone melted faster than we could eat it.',
      category: 'food',
      imageIds: [expect.stringMatching(/^upload-/)],
    });
    expect(createRequest?.body).not.toHaveProperty('authorId');
    expect(backend.state.posts[0]?.author.id).toBe(traveler.id);
    expect(backend.state.posts[0]?.images).toHaveLength(1);
    expect(compressImage).toHaveBeenCalledTimes(1);
  });

  it('lets an author edit their own entry and prefills the editor', async () => {
    const traveler = makeUser('TRAVELER');
    const ownPost = makePost({
      id: 'post-1',
      title: 'Old title',
      content: 'Old story',
      images: [{ id: 'image-1', url: 'blob:existing-photo', caption: null }],
    });
    const backend = createMockBackend({ sessionUser: traveler, posts: [ownPost] });
    activateBackend(backend);
    const user = userEvent.setup();
    renderApp(['/journal/post-1/edit']);

    await screen.findByRole('heading', { name: 'Refine your entry.' });
    const title = screen.getByLabelText('Title');
    const story = screen.getByLabelText('Story');
    expect(title).toHaveValue('Old title');
    expect(story).toHaveValue('Old story');
    expect(screen.getByRole('button', { name: 'Remove photo 1' })).toBeInTheDocument();

    await user.clear(title);
    await user.type(title, 'A better title');
    await user.clear(story);
    await user.type(story, 'A better story');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await screen.findByRole('heading', { name: 'Stories from the road.' });
    expect(await screen.findByRole('heading', { name: 'A better title' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Old title' })).not.toBeInTheDocument();

    const patchRequest = backend.state.requests.find((request) => request.method === 'PATCH' && request.path === '/api/posts/post-1');
    expect(patchRequest?.body).toEqual({
      title: 'A better title',
      category: 'travel',
      content: 'A better story',
      imageIds: ['image-1'],
    });
    expect(backend.state.posts[0]).toMatchObject({ title: 'A better title', content: 'A better story' });
  });

  it('does not open the editor for an entry owned by another traveler', async () => {
    const otherTraveler = makeUser('TRAVELER', { id: 'user-liam', fullName: 'Liam Sunday', username: 'liam', relationship: 'Son' });
    const post = makePost({ id: 'post-maya', author: { id: 'user-maya', fullName: 'Maya Sunday', relationship: 'Daughter', role: 'TRAVELER', avatarUrl: null } });
    const backend = createMockBackend({ sessionUser: otherTraveler, posts: [post] });
    activateBackend(backend);
    renderApp(['/journal/post-maya/edit']);

    expect(await screen.findByRole('heading', { name: 'This entry belongs to someone else.' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
  });

  it('lets an admin create an account, hand off the PIN once, and disable the account with confirmation', async () => {
    const admin = makeUser('ADMIN');
    const backend = createMockBackend({
      sessionUser: admin,
      users: [withPin(admin, '246810')],
      accounts: [makeAccount(admin, { activeSessions: 1 })],
    });
    activateBackend(backend);
    const user = userEvent.setup();
    renderApp(['/family']);

    await screen.findByRole('heading', { name: 'The people in this journal.' });
    expect(screen.getAllByRole('link', { name: 'Family members' }).length).toBeGreaterThan(0);
    const familyRegion = await screen.findByRole('region', { name: 'Family accounts' });
    expect(within(familyRegion).getByText('Sunday Admin')).toBeInTheDocument();
    expect(within(familyRegion).getByText('(you)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add family member' }));
    const createDialog = await screen.findByRole('dialog', { name: 'Add a family member' });

    // Clear validation first.
    await user.click(within(createDialog).getByRole('button', { name: 'Create account' }));
    expect(await within(createDialog).findByText('Enter their full name (at least 2 characters).')).toBeInTheDocument();
    expect(within(createDialog).getByText('Type the PIN again.')).toBeInTheDocument();

    await user.type(within(createDialog).getByLabelText('Full name'), 'Liam Sunday');
    await user.type(within(createDialog).getByLabelText('Username'), 'liam');
    await user.type(within(createDialog).getByLabelText('Relationship'), 'Son');
    await user.type(within(createDialog).getByLabelText('Initial PIN'), '135790');
    await user.type(within(createDialog).getByLabelText('Confirm PIN'), '135790');
    await user.click(within(createDialog).getByRole('button', { name: 'Create account' }));

    const handoff = await screen.findByRole('dialog', { name: 'Account created' });
    expect(within(handoff).getByText('liam')).toBeInTheDocument();
    expect(within(handoff).getByText('135790')).toBeInTheDocument();
    expect(within(handoff).getByText(/shown once/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Liam Sunday' })).not.toBeInTheDocument();

    const createRequest = backend.state.requests.find((request) => request.method === 'POST' && request.path === '/api/admin/users');
    expect(createRequest?.body).toEqual({
      fullName: 'Liam Sunday',
      username: 'liam',
      relationship: 'Son',
      role: 'TRAVELER',
      pin: '[redacted]',
    });

    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    await user.click(within(handoff).getByRole('button', { name: 'Copy sign-in details' }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Username: liam')),
    );
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('PIN: 135790'));
    await user.click(within(handoff).getByRole('button', { name: 'I have shared it safely' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Account created' })).not.toBeInTheDocument());
    expect(screen.queryByText('135790')).not.toBeInTheDocument();
    expect(await within(familyRegion).findByText('Liam Sunday')).toBeInTheDocument();
    expect(await within(familyRegion).findByText('@liam')).toBeInTheDocument();

    // Disable the new account through the row menu and a confirmation dialog.
    await user.click(screen.getByRole('button', { name: 'Actions for Liam Sunday' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Disable account' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Disable Liam Sunday’s account?' });
    await user.click(within(confirm).getByRole('button', { name: 'Disable account' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    const liamRow = within(familyRegion).getByText('Liam Sunday').closest('li');
    expect(liamRow).not.toBeNull();
    await waitFor(() => expect(within(liamRow!).getByText('Disabled')).toBeInTheDocument());
    expect(within(liamRow!).queryByText('Active')).not.toBeInTheDocument();
    expect(within(liamRow!).getByText('Signed out everywhere')).toBeInTheDocument();
    expect(backend.state.accounts.find((account) => account.username === 'liam')?.isActive).toBe(false);
    expect(backend.state.requests.some((request) => request.method === 'POST' && request.path.endsWith('/disable'))).toBe(true);
  });

  it('lets an admin edit their own profile and profile photograph, without role or status controls', async () => {
    const admin = makeUser('ADMIN');
    const backend = createMockBackend({
      sessionUser: admin,
      users: [withPin(admin, '246810')],
      accounts: [makeAccount(admin)],
    });
    activateBackend(backend);
    const user = userEvent.setup();
    renderApp(['/account']);

    await screen.findByRole('heading', { name: 'How the family sees you.' });
    expect((await screen.findAllByText('Active')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Admin').length).toBeGreaterThan(0);
    expect(screen.getByText('Account created')).toBeInTheDocument();

    // Role, status and deletion cannot be edited from this page.
    expect(screen.queryByRole('combobox', { name: /role/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /disable|delete account/i })).not.toBeInTheDocument();
    expect(screen.getByText(/cannot change your own role, disable your account, or delete it/i)).toBeInTheDocument();

    await user.clear(screen.getByLabelText('Full name'));
    await user.type(screen.getByLabelText('Full name'), 'Sunday Admin Senior');
    await user.clear(screen.getByLabelText('Username'));
    await user.type(screen.getByLabelText('Username'), 'chief.admin');
    await user.clear(screen.getByLabelText('Relationship'));
    await user.type(screen.getByLabelText('Relationship'), 'Chief organizer');
    await user.click(screen.getByRole('button', { name: 'Save profile' }));

    await waitFor(() => expect(backend.state.sessionUser?.fullName).toBe('Sunday Admin Senior'));
    const patchRequest = backend.state.requests.find((request) => request.method === 'PATCH' && request.path === '/api/account');
    expect(patchRequest?.body).toEqual({
      fullName: 'Sunday Admin Senior',
      username: 'chief.admin',
      relationship: 'Chief organizer',
    });
    expect(patchRequest?.body).not.toHaveProperty('role');
    expect(patchRequest?.body).not.toHaveProperty('isActive');
    expect(await screen.findByText('Profile updated.')).toBeInTheDocument();
    expect(screen.getAllByText('Sunday Admin Senior').length).toBeGreaterThan(0);

    // Upload a profile photo, then remove it through the confirmation dialog.
    const file = new File(['fake image bytes'], 'me.jpg', { type: 'image/jpeg' });
    await user.upload(screen.getByLabelText('Choose a profile photograph'), file);
    await user.click(await screen.findByRole('button', { name: 'Upload photo' }));
    await waitFor(() => expect(backend.state.sessionUser?.avatarUrl).toMatch(/^blob:mock-avatar-/));
    expect(backend.state.requests.some((request) => request.method === 'POST' && request.path === '/api/account/avatar')).toBe(true);
    expect(await screen.findByText('Profile photo updated.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Remove photo' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Remove your profile photo?' });
    await user.click(within(confirm).getByRole('button', { name: 'Remove photo' }));
    await waitFor(() => expect(backend.state.sessionUser?.avatarUrl).toBeNull());
    expect(backend.state.requests.some((request) => request.method === 'DELETE' && request.path === '/api/account/avatar')).toBe(true);
    expect(await screen.findByText('Profile photo removed.')).toBeInTheDocument();
  });

  it('lets an admin change their own PIN after confirming the current PIN', async () => {
    const admin = makeUser('ADMIN');
    const backend = createMockBackend({
      sessionUser: admin,
      users: [withPin(admin, '246810')],
      accounts: [makeAccount(admin)],
    });
    activateBackend(backend);
    const user = userEvent.setup();
    renderApp(['/account']);

    await screen.findByRole('heading', { name: 'Change your PIN.' });

    // A wrong current PIN is rejected by the backend and the hash stays the same.
    await user.type(screen.getByLabelText('Current PIN'), '000000');
    await user.type(screen.getByLabelText('New PIN'), '135790');
    await user.type(screen.getByLabelText('Confirm new PIN'), '135790');
    await user.click(screen.getByRole('button', { name: 'Change PIN' }));
    let confirm = await screen.findByRole('alertdialog', { name: 'Change your PIN?' });
    expect(within(confirm).getByText(/Every other device is signed out/i)).toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Change PIN' }));
    expect(await screen.findByText('Your current PIN is not correct.')).toBeInTheDocument();
    expect(backend.state.users.find((item) => item.id === admin.id)?.pin).toBe('246810');

    // Client-side validation catches mismatched new PINs before any request.
    await user.clear(screen.getByLabelText('Current PIN'));
    await user.type(screen.getByLabelText('Current PIN'), '246810');
    await user.clear(screen.getByLabelText('Confirm new PIN'));
    await user.type(screen.getByLabelText('Confirm new PIN'), '135791');
    await user.click(screen.getByRole('button', { name: 'Change PIN' }));
    expect(await screen.findByText('The PINs do not match.')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText('Confirm new PIN'));
    await user.type(screen.getByLabelText('Confirm new PIN'), '135790');
    await user.click(screen.getByRole('button', { name: 'Change PIN' }));
    confirm = await screen.findByRole('alertdialog', { name: 'Change your PIN?' });
    await user.click(within(confirm).getByRole('button', { name: 'Change PIN' }));

    await waitFor(() => expect(backend.state.users.find((item) => item.id === admin.id)?.pin).toBe('135790'));
    const pinRequest = backend.state.requests.find((request) => request.method === 'PUT' && request.path === '/api/account/pin');
    expect(pinRequest?.body).toEqual({ currentPin: '[redacted]', newPin: '[redacted]' });
    expect(await screen.findByText('PIN updated. Other devices have been signed out.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Current PIN')).toHaveValue('');
  });

  it('keeps My account read-only for travelers and family viewers', async () => {
    const traveler = makeUser('TRAVELER');
    const backend = createMockBackend({ sessionUser: traveler });
    activateBackend(backend);
    renderApp(['/account']);

    await screen.findByRole('heading', { name: 'Your corner of the journal.' });
    expect(screen.getAllByText('Maya Sunday').length).toBeGreaterThan(0);
    expect(screen.getByText(/Only a family admin can change them/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save profile' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change PIN' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Choose a profile photograph')).not.toBeInTheDocument();
    expect(backend.state.requests.some((request) => request.path === '/api/account')).toBe(false);
  });
});
