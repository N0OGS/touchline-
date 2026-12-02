import {
  User,
  onAuthStateChanged,
  onIdTokenChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth, googleAuthProvider } from './firebase.ts';

export interface AuthClientState {
  user: {
    uid: string;
    email: string | null;
    displayName: string | null;
    photoURL: string | null;
  } | null;
  isAuthReady: boolean;
  isSigningIn: boolean;
  error: string | null;
}

type AuthStateListener = (state: AuthClientState) => void;
type SignInCallback = (user: AuthClientState['user']) => void;

// Kept strictly in memory (never written to localStorage)
let inMemoryIdToken: string | null = null;
let authState: AuthClientState = {
  user: null,
  isAuthReady: false,
  isSigningIn: false,
  error: null,
};
let initialized = false;

const listeners = new Set<AuthStateListener>();
const signInCallbacks = new Set<SignInCallback>();

function toPublicUser(u: User | null): AuthClientState['user'] {
  if (!u) return null;
  return {
    uid: u.uid,
    email: u.email,
    displayName: u.displayName,
    photoURL: u.photoURL,
  };
}

function notify() {
  const snapshot: AuthClientState = { ...authState };
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch (err) {
      console.warn('[AuthClient] Listener error:', err);
    }
  });
}

export function initAuthListener(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  onAuthStateChanged(auth, async (fbUser) => {
    const prevUid = authState.user?.uid || null;
    const nextUser = toPublicUser(fbUser);

    if (fbUser) {
      try {
        inMemoryIdToken = await fbUser.getIdToken();
      } catch {
        inMemoryIdToken = null;
      }
    } else {
      inMemoryIdToken = null;
    }

    authState = {
      ...authState,
      user: nextUser,
      isAuthReady: true,
      error: null,
    };
    notify();

    if (nextUser && nextUser.uid !== prevUid) {
      signInCallbacks.forEach((cb) => {
        try {
          cb(nextUser);
        } catch {}
      });
    }
  });

  onIdTokenChanged(auth, async (fbUser) => {
    if (fbUser) {
      try {
        inMemoryIdToken = await fbUser.getIdToken();
      } catch {
        inMemoryIdToken = null;
      }
    } else {
      inMemoryIdToken = null;
    }
  });
}

export function getAuthState(): AuthClientState {
  if (!initialized && typeof window !== 'undefined') {
    initAuthListener();
  }
  return { ...authState };
}

export function subscribeAuth(listener: AuthStateListener): () => void {
  if (!initialized && typeof window !== 'undefined') {
    initAuthListener();
  }
  listeners.add(listener);
  listener({ ...authState });
  return () => {
    listeners.delete(listener);
  };
}

export function onUserAuthenticated(callback: SignInCallback): () => void {
  if (!initialized && typeof window !== 'undefined') {
    initAuthListener();
  }
  signInCallbacks.add(callback);
  return () => {
    signInCallbacks.delete(callback);
  };
}

export async function getIdTokenOrNull(forceRefresh: boolean = false): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  if (!initialized) {
    initAuthListener();
  }
  const current = auth.currentUser;
  if (!current) {
    inMemoryIdToken = null;
    return null;
  }
  try {
    if (!forceRefresh && inMemoryIdToken) {
      return inMemoryIdToken;
    }
    const token = await current.getIdToken(forceRefresh);
    inMemoryIdToken = token;
    return token;
  } catch {
    return null;
  }
}

export async function signInWithGoogle(): Promise<{
  success: boolean;
  user?: AuthClientState['user'];
  error?: string;
}> {
  if (typeof window === 'undefined') {
    return { success: false, error: 'Sign-In is only available in the browser.' };
  }
  if (!initialized) {
    initAuthListener();
  }

  authState = { ...authState, isSigningIn: true, error: null };
  notify();

  try {
    const result = await signInWithPopup(auth, googleAuthProvider);
    const fbUser = result.user;
    inMemoryIdToken = await fbUser.getIdToken(true);
    const publicUser = toPublicUser(fbUser);

    authState = {
      user: publicUser,
      isAuthReady: true,
      isSigningIn: false,
      error: null,
    };
    notify();

    signInCallbacks.forEach((cb) => {
      try {
        cb(publicUser);
      } catch {}
    });

    return { success: true, user: publicUser };
  } catch (err: any) {
    const code = err?.code || '';
    let friendly = 'Google Sign-In did not complete. Your offline data remains saved locally.';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      friendly = 'Sign-In popup was closed before completing.';
    } else if (code === 'auth/popup-blocked') {
      friendly = 'Browser blocked the Sign-In popup. Please allow popups and try again.';
    } else if (err?.message) {
      friendly = err.message;
    }

    authState = {
      ...authState,
      isSigningIn: false,
      error: friendly,
    };
    notify();
    return { success: false, error: friendly };
  }
}

export async function signOutGoogle(): Promise<void> {
  inMemoryIdToken = null;
  try {
    await signOut(auth);
  } finally {
    authState = {
      user: null,
      isAuthReady: true,
      isSigningIn: false,
      error: null,
    };
    notify();
  }
}

/**
 * Fetch wrapper that attaches Firebase ID Token from memory and retries once on 401
 * with a refreshed token if a signed-in user exists.
 */
export async function authedFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const token = await getIdTokenOrNull(false);
  const headers = new Headers(init.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(input, { ...init, headers });

  if (res.status === 401 && auth.currentUser) {
    const refreshed = await getIdTokenOrNull(true);
    if (refreshed && refreshed !== token) {
      const retryHeaders = new Headers(init.headers || {});
      retryHeaders.set('Authorization', `Bearer ${refreshed}`);
      return fetch(input, { ...init, headers: retryHeaders });
    }
  }

  return res;
}
