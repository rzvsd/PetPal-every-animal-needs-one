import { Capacitor } from '@capacitor/core';
import { supabase, isSupabaseConfigured } from './supabaseClient';

// Crashes and unexpected errors go to the client_errors table (moderators
// read them), so problems in the pilot are seen without the phone in hand.
// Only the error itself is sent: never form values, tokens or messages.
// Signed-out visitors are not recorded (the database refuses them).
const sent = new Set();
let screen = '';

export function setErrorScreen(name) { screen = String(name || '').slice(0, 100); }

function describe(error) {
  if (error instanceof Error) return { message: `${error.name}: ${error.message}`, stack: error.stack || '' };
  if (typeof error === 'string') return { message: error, stack: '' };
  try { return { message: JSON.stringify(error).slice(0, 500), stack: '' }; } catch { return { message: String(error), stack: '' }; }
}

export async function reportClientError(kind, error, extraStack = '') {
  if (!isSupabaseConfigured || !supabase) return false;
  const { message, stack } = describe(error);
  // The same error repeating in a loop is reported once per app start.
  const key = `${kind}:${message}`;
  if (sent.has(key) || sent.size >= 20) return false;
  sent.add(key);
  try {
    const { data: session } = await supabase.auth.getSession();
    if (!session?.session) return false;
    const { error: rpcError } = await supabase.rpc('report_client_error', {
      kind_input: kind,
      message_input: message.slice(0, 500),
      stack_input: `${stack}${extraStack ? `\n${extraStack}` : ''}`.slice(0, 4000) || null,
      screen_input: screen || null,
      app_version_input: (process.env.REACT_APP_VERSION || '').slice(0, 40) || null,
      platform_input: Capacitor.getPlatform(),
      user_agent_input: typeof navigator === 'undefined' ? null : navigator.userAgent.slice(0, 300),
    });
    return !rpcError;
  } catch {
    // Reporting must never cause a second failure.
    return false;
  }
}

// Network failures are expected on a phone and already shown to the person,
// so they are not reported.
const isNetwork = error => /failed to fetch|network ?error|load failed|internet/i.test(error?.message || String(error || ''));

export function installGlobalErrorReporting(target = window) {
  const onError = event => { if (event?.error && !isNetwork(event.error)) reportClientError('UNHANDLED', event.error); };
  const onRejection = event => { if (!isNetwork(event?.reason)) reportClientError('REJECTION', event?.reason); };
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}
