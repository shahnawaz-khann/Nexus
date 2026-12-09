'use client';

import { useAuth } from '@clerk/nextjs';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

const TEST_TOKEN_STORAGE_KEY = 'nexus_test_auth_token';

export interface AuthContextValue {
  isLoaded: boolean;
  isSignedIn: boolean;
  userId: string | null;
  isTestMode: boolean;
  getToken: () => Promise<string | null>;
  signInTestUser: (token: string) => void;
  signOutSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function isTestAuthEnabled(): boolean {
  return (
    process.env.NODE_ENV !== 'production' &&
    process.env.NEXT_PUBLIC_AUTH_PROVIDER === 'test'
  );
}

function extractTestUserId(token: string | null): string | null {
  if (!token || !token.startsWith('test:')) {
    return null;
  }
  const parts = token.split(':');
  return parts[1] && parts[1].trim().length > 0 ? parts[1].trim() : null;
}

export function TestAuthSessionProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    const stored = window.sessionStorage.getItem(TEST_TOKEN_STORAGE_KEY);
    setToken(stored);
    setIsLoaded(true);
  }, []);

  const getToken = useCallback(async () => {
    return window.sessionStorage.getItem(TEST_TOKEN_STORAGE_KEY);
  }, []);

  const signInTestUser = useCallback((newToken: string) => {
    window.sessionStorage.setItem(TEST_TOKEN_STORAGE_KEY, newToken);
    setToken(newToken);
  }, []);

  const signOutSession = useCallback(async () => {
    window.sessionStorage.removeItem(TEST_TOKEN_STORAGE_KEY);
    setToken(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        isLoaded,
        isSignedIn: Boolean(token),
        userId: extractTestUserId(token),
        isTestMode: true,
        getToken,
        signInTestUser,
        signOutSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function ClerkAuthSessionProvider({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn, userId, getToken, signOut } = useAuth();

  const handleGetToken = useCallback(async () => {
    return getToken();
  }, [getToken]);

  const handleSignOut = useCallback(async () => {
    await signOut();
  }, [signOut]);

  return (
    <AuthContext.Provider
      value={{
        isLoaded,
        isSignedIn: Boolean(isSignedIn),
        userId: userId ?? null,
        isTestMode: false,
        getToken: handleGetToken,
        signInTestUser: () => {},
        signOutSession: handleSignOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useNexusAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useNexusAuth must be used inside AuthSessionProvider');
  }
  return ctx;
}
