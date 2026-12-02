import { supabase } from './supabaseClient';
import { signOutOfSupabase, signUpWithSupabase } from './supabaseApi';
import { reportClientError } from './errorReporting';
import { photoFailureMessage, photoNotAllowed, prepareImageForUpload } from './imageUpload';

jest.mock('./supabaseClient', () => ({
  authLinkHost: '',
  isSupabaseConfigured: true,
  demoSupabaseCredentials: {},
  supabase: {
    auth: { signOut: jest.fn(), _removeSession: jest.fn(), signUp: jest.fn(), getSession: jest.fn() },
    rpc: jest.fn(),
  },
}));

beforeEach(() => jest.clearAllMocks());

test('signing out without a connection still forgets the session on this device', async () => {
  supabase.auth.signOut.mockResolvedValue({ error: new TypeError('Failed to fetch') });
  await signOutOfSupabase();
  expect(supabase.auth._removeSession).toHaveBeenCalledTimes(1);
});

test('a normal sign-out does not need the fallback', async () => {
  supabase.auth.signOut.mockResolvedValue({ error: null });
  await signOutOfSupabase();
  expect(supabase.auth._removeSession).not.toHaveBeenCalled();
});

test('sign-up details are clipped to the profile limits', async () => {
  supabase.auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
  await signUpWithSupabase({ email: 'a@b.ro', password: 'long-enough', displayName: 'N'.repeat(500), city: 'C'.repeat(500), coarseArea: ' Centru ' });
  const { data } = supabase.auth.signUp.mock.calls[0][0].options;
  expect(data.display_name).toHaveLength(80);
  expect(data.city).toHaveLength(100);
  expect(data.coarse_area).toBe('Centru');
});

test('an error is reported once, and only for a signed-in person', async () => {
  supabase.auth.getSession.mockResolvedValue({ data: { session: null } });
  expect(await reportClientError('CRASH', new Error('signed out'))).toBe(false);
  expect(supabase.rpc).not.toHaveBeenCalled();

  supabase.auth.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
  supabase.rpc.mockResolvedValue({ error: null });
  expect(await reportClientError('CRASH', new Error('boom'))).toBe(true);
  expect(await reportClientError('CRASH', new Error('boom'))).toBe(false);
  expect(supabase.rpc).toHaveBeenCalledTimes(1);
  expect(supabase.rpc.mock.calls[0][1].message_input).toBe('Error: boom');
});

test('photos: only JPEG, PNG and WebP up to 10 MB', () => {
  expect(photoNotAllowed({ type: 'text/html', size: 10 })).toBe(true);
  expect(photoNotAllowed({ type: 'image/jpeg', size: 11 * 1024 * 1024 })).toBe(true);
  expect(photoNotAllowed({ type: 'image/webp', size: 1024 })).toBe(false);
});

test('a damaged photo gets its own message', async () => {
  global.createImageBitmap = jest.fn().mockRejectedValue(new Error('The source image could not be decoded.'));
  const failure = await prepareImageForUpload(new Blob(['x'])).catch(error => error);
  expect(failure.code).toBe('IMAGE_UNREADABLE');
  expect(photoFailureMessage(failure, key => key)).toBe('fx.photoUnreadable');
});
