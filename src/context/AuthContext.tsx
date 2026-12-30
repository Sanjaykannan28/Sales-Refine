import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { FirebaseError } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  fetchSignInMethodsForEmail,
  GoogleAuthProvider,
  linkWithCredential,
  OAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type AuthCredential,
  type User,
} from 'firebase/auth';
import { doc, setDoc } from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  isFirebaseAvailable,
  microsoftProvider,
} from '../firebase';
import { Modal } from '../components/Modal';

export interface PendingAccountLink {
  email: string | null;
  providerLabel: string;
  existingMethods: string[];
  credential: AuthCredential;
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  needsEmailVerification: boolean;
  firebaseEnabled: boolean;
  signingIn: boolean;
  authProviderBusy: 'email' | 'google' | 'microsoft' | 'reset' | 'verify' | null;
  pendingLink: PendingAccountLink | null;
  clearPendingLink: () => void;
  authError: string | null;
  authNotice: string | null;
  clearAuthError: () => void;
  clearAuthNotice: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithMicrosoft: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (name: string, email: string, password: string) => Promise<boolean>;
  sendPasswordReset: (email: string) => Promise<boolean>;
  resendVerificationEmail: () => Promise<boolean>;
  refreshEmailVerification: () => Promise<boolean>;
  signOutUser: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isPasswordOnlyUnverified(u: User | null): boolean {
  if (!u) return false;
  if (u.emailVerified) return false;
  const providers = u.providerData.map((p) => p.providerId);
  return providers.includes('password');
}

function methodLabel(method: string): string {
  switch (method) {
    case 'google.com':
      return 'Google';
    case 'microsoft.com':
      return 'Microsoft';
    case 'password':
      return 'Email and password';
    default:
      return method;
  }
}

function extractErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  return '';
}

function formatAuthError(err: unknown, contextProvider?: string): string {
  const code = extractErrorCode(err);
  const hostname = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please double-check your details and try again.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Sign in with that method instead (or use "Forgot password?").';
    case 'auth/weak-password':
      return 'Password is too weak. Please use at least 8 characters.';
    case 'auth/popup-blocked':
      return `Your browser blocked the ${contextProvider || 'sign-in'} popup. Allow pop-ups for this site in your browser address bar, then try again.`;
    case 'auth/popup-closed-by-user':
      return 'The sign-in popup was closed before completing login. Please try again.';
    case 'auth/cancelled-popup-request':
      return 'A previous sign-in window was cancelled. Please click the button once and complete sign-in.';
    case 'auth/unauthorized-domain':
      return `The domain "${hostname}" is not authorized for sign-in yet. Add "${hostname}" under Firebase Console → Authentication → Settings → Authorized domains, then refresh and retry.`;
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication. Check your internet connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts were made. Wait a moment before trying again.';
    case 'auth/operation-not-allowed':
      return `${contextProvider || 'This sign-in method'} is not enabled yet in Firebase Console → Authentication → Sign-in method.`;
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact support if you believe this is a mistake.';
    case 'auth/credential-already-in-use':
      return 'This sign-in method is already linked to another account.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method. Sign in with your original method to link your accounts so your projects stay together.';
    default: {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('popup-blocked')) {
        return 'Your browser blocked the sign-in popup. Allow pop-ups for this site, then try again.';
      }
      if (msg.includes('unauthorized-domain')) {
        return `The domain "${hostname}" is not authorized in Firebase Authentication. Add it under Authorized domains and retry.`;
      }
      if (msg.includes('network-request-failed')) {
        return 'Network error while contacting Firebase Authentication. Check your connection and try again.';
      }
      return msg || 'Unable to complete sign-in right now. Please try again.';
    }
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!isFirebaseAvailable);
  const [authProviderBusy, setAuthProviderBusy] = useState<'email' | 'google' | 'microsoft' | 'reset' | 'verify' | null>(null);
  const [pendingLink, setPendingLink] = useState<PendingAccountLink | null>(null);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const signingIn = authProviderBusy !== null;
  const needsEmailVerification = isPasswordOnlyUnverified(user);

  const upsertUserProfile = useCallback(async (targetUser: User) => {
    if (!db || isPasswordOnlyUnverified(targetUser)) return;
    try {
      const payload: Record<string, string> = {
        uid: targetUser.uid,
        updatedAt: new Date().toISOString(),
      };
      if (targetUser.displayName) payload.displayName = targetUser.displayName.slice(0, 120);
      if (targetUser.email) payload.email = targetUser.email.slice(0, 254);
      if (targetUser.photoURL) payload.photoURL = targetUser.photoURL.slice(0, 500);
      await setDoc(doc(db, 'users', targetUser.uid), payload, { merge: true });
    } catch {
      // Non-fatal profile sync error
    }
  }, []);

  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        await upsertUserProfile(nextUser);
      }
    });
    return () => unsub();
  }, [upsertUserProfile]);

  const tryFinishPendingLink = useCallback(
    async (signedInUser: User) => {
      if (!pendingLink) return;
      const toLink = pendingLink;
      try {
        await linkWithCredential(signedInUser, toLink.credential);
        setPendingLink(null);
        setAuthNotice(`Linked your ${toLink.providerLabel} account so all your projects stay together.`);
      } catch (err) {
        const code = extractErrorCode(err);
        setPendingLink(null);
        if (code === 'auth/provider-already-linked') {
          setAuthNotice(`Your ${toLink.providerLabel} account is already linked.`);
        } else {
          setAuthError(`Signed in, but could not automatically link ${toLink.providerLabel}: ${formatAuthError(err, toLink.providerLabel)}`);
        }
      }
    },
    [pendingLink]
  );

  const handleAccountExistsError = useCallback(async (err: unknown, providerLabel: string, isGoogle: boolean) => {
    const email =
      err && typeof err === 'object' && 'customData' in err
        ? ((err as { customData?: { email?: string } }).customData?.email ?? null)
        : null;
    const credential = isGoogle
      ? GoogleAuthProvider.credentialFromError(err as FirebaseError)
      : OAuthProvider.credentialFromError(err as FirebaseError);

    let existingMethods: string[] = [];
    if (auth && email) {
      try {
        existingMethods = await fetchSignInMethodsForEmail(auth, email);
      } catch {
        existingMethods = [];
      }
    }

    if (credential) {
      setPendingLink({
        email,
        providerLabel,
        existingMethods,
        credential,
      });
    }

    const methodText =
      existingMethods.length > 0
        ? existingMethods.map(methodLabel).join(' or ')
        : 'your original sign-in method (Google, Microsoft, or Email and password)';

    setAuthError(
      email
        ? `An account already exists for ${email} using ${methodText}. Sign in with ${methodText} now and we will link ${providerLabel} automatically so your projects are not split.`
        : `An account already exists with this email using ${methodText}. Sign in with that method now and we will link ${providerLabel} automatically so your projects are not split.`
    );
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!auth || !googleProvider) {
      setAuthError('Google Sign-In is not configured for this environment.');
      return;
    }
    setAuthProviderBusy('google');
    setAuthError(null);
    setAuthNotice(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await tryFinishPendingLink(cred.user);
      await upsertUserProfile(cred.user);
    } catch (err) {
      if (extractErrorCode(err) === 'auth/account-exists-with-different-credential') {
        await handleAccountExistsError(err, 'Google', true);
      } else {
        setAuthError(formatAuthError(err, 'Google'));
      }
    } finally {
      setAuthProviderBusy(null);
    }
  }, [handleAccountExistsError, tryFinishPendingLink, upsertUserProfile]);

  const signInWithMicrosoft = useCallback(async () => {
    if (!auth || !microsoftProvider) {
      setAuthError('Microsoft Sign-In is not configured for this environment.');
      return;
    }
    setAuthProviderBusy('microsoft');
    setAuthError(null);
    setAuthNotice(null);
    try {
      const cred = await signInWithPopup(auth, microsoftProvider);
      await tryFinishPendingLink(cred.user);
      await upsertUserProfile(cred.user);
    } catch (err) {
      if (extractErrorCode(err) === 'auth/account-exists-with-different-credential') {
        await handleAccountExistsError(err, 'Microsoft', false);
      } else {
        setAuthError(formatAuthError(err, 'Microsoft'));
      }
    } finally {
      setAuthProviderBusy(null);
    }
  }, [handleAccountExistsError, tryFinishPendingLink, upsertUserProfile]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      if (!auth) {
        setAuthError('Email Sign-In is not configured for this environment.');
        return;
      }
      setAuthProviderBusy('email');
      setAuthError(null);
      setAuthNotice(null);
      try {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        if (cred.user.emailVerified) {
          await tryFinishPendingLink(cred.user);
          await upsertUserProfile(cred.user);
        }
      } catch (err) {
        setAuthError(formatAuthError(err, 'Email and password'));
      } finally {
        setAuthProviderBusy(null);
      }
    },
    [tryFinishPendingLink, upsertUserProfile]
  );

  const signUpWithEmail = useCallback(async (name: string, email: string, password: string): Promise<boolean> => {
    if (!auth) {
      setAuthError('Email Sign-Up is not configured for this environment.');
      return false;
    }
    setAuthProviderBusy('email');
    setAuthError(null);
    setAuthNotice(null);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const cleanName = name.trim().slice(0, 120);
      if (cleanName) {
        await updateProfile(cred.user, { displayName: cleanName });
      }
      await sendEmailVerification(cred.user);
      setUser(auth.currentUser ? { ...auth.currentUser } as User : cred.user);
      setAuthNotice(`Verification email sent to ${email.trim()}. Please click the link in your inbox before entering SalesLift.`);
      return true;
    } catch (err) {
      setAuthError(formatAuthError(err, 'Email and password'));
      return false;
    } finally {
      setAuthProviderBusy(null);
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string): Promise<boolean> => {
    if (!auth) {
      setAuthError('Password reset is not configured for this environment.');
      return false;
    }
    setAuthProviderBusy('reset');
    setAuthError(null);
    setAuthNotice(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setAuthNotice(`If an account exists for ${email.trim()}, a password reset link has been sent.`);
      return true;
    } catch (err) {
      setAuthError(formatAuthError(err, 'Password reset'));
      return false;
    } finally {
      setAuthProviderBusy(null);
    }
  }, []);

  const resendVerificationEmail = useCallback(async (): Promise<boolean> => {
    if (!auth?.currentUser) {
      setAuthError('Please sign in first to resend the verification email.');
      return false;
    }
    setAuthProviderBusy('verify');
    setAuthError(null);
    setAuthNotice(null);
    try {
      await sendEmailVerification(auth.currentUser);
      setAuthNotice(`Verification email resent to ${auth.currentUser.email || 'your email address'}. Check your inbox and spam folder.`);
      return true;
    } catch (err) {
      setAuthError(formatAuthError(err, 'Email verification'));
      return false;
    } finally {
      setAuthProviderBusy(null);
    }
  }, []);

  const refreshEmailVerification = useCallback(async (): Promise<boolean> => {
    if (!auth?.currentUser) return false;
    setAuthProviderBusy('verify');
    setAuthError(null);
    setAuthNotice(null);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      const refreshed = auth.currentUser;
      if (refreshed.emailVerified) {
        setUser(refreshed);
        await tryFinishPendingLink(refreshed);
        await upsertUserProfile(refreshed);
        return true;
      }
      setAuthError('Your email address is not verified yet. Click the link in the email we sent you, then try again.');
      return false;
    } catch (err) {
      setAuthError(formatAuthError(err, 'Email verification'));
      return false;
    } finally {
      setAuthProviderBusy(null);
    }
  }, [tryFinishPendingLink, upsertUserProfile]);

  const signOutUser = useCallback(async () => {
    if (!auth) return;
    setSignOutConfirmOpen(true);
  }, []);

  const confirmSignOut = useCallback(async () => {
    if (!auth) return;
    setSigningOut(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      await signOut(auth);
      setUser(null);
      setPendingLink(null);
      setSignOutConfirmOpen(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-out failed.');
    } finally {
      setSigningOut(false);
    }
  }, []);

  const cancelSignOut = useCallback(() => {
    if (signingOut) return;
    setSignOutConfirmOpen(false);
  }, [signingOut]);

  const getIdToken = useCallback(async () => {
    if (!auth?.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);
  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);
  const clearPendingLink = useCallback(() => setPendingLink(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        needsEmailVerification,
        firebaseEnabled: isFirebaseAvailable,
        signingIn,
        authProviderBusy,
        pendingLink,
        clearPendingLink,
        authError,
        authNotice,
        clearAuthError,
        clearAuthNotice,
        signInWithGoogle,
        signInWithMicrosoft,
        signInWithEmail,
        signUpWithEmail,
        sendPasswordReset,
        resendVerificationEmail,
        refreshEmailVerification,
        signOutUser,
        getIdToken,
      }}
    >
      {children}
      <Modal
        open={signOutConfirmOpen}
        onClose={cancelSignOut}
        title="Sign out"
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-5">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Are you sure you want to sign out?
          </p>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
            <button
              type="button"
              onClick={cancelSignOut}
              disabled={signingOut}
              className="w-full sm:w-auto px-4 py-2 rounded-lg text-sm font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={confirmSignOut}
              disabled={signingOut}
              className="w-full sm:w-auto px-4 py-2 rounded-lg text-sm font-medium bg-red-600 hover:bg-red-700 text-white transition-colors cursor-pointer disabled:opacity-60"
            >
              {signingOut ? 'Signing out...' : 'Sign out'}
            </button>
          </div>
        </div>
      </Modal>
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
