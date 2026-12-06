"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  getCurrentUser,
  logoutUser,
  type CurrentUser,
} from "@/services/auth.service";
import { clearWishlistCache } from "@/services/wishlist.service";

type AuthContextValue = {
  user: CurrentUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  setUser: (user: CurrentUser | null) => void;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

type AuthProviderProps = {
  children: ReactNode;
};

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUserState] = useState<CurrentUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const setUser = useCallback((nextUser: CurrentUser | null) => {
    clearWishlistCache();
    setUserState(nextUser);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const me = await getCurrentUser();
      setUserState(me);
    } catch {
      clearWishlistCache();
      setUserState(null);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutUser();
    } catch {
      // Clear local auth state even if API logout fails.
    } finally {
      clearWishlistCache();
      setUserState(null);
    }
  }, []);

  useEffect(() => {
    let isActive = true;

    const bootstrapAuth = async () => {
      try {
        const me = await getCurrentUser();
        if (isActive) setUserState(me);
      } catch {
        if (isActive) {
          clearWishlistCache();
          setUserState(null);
        }
      } finally {
        if (isActive) setIsLoading(false);
      }
    };

    bootstrapAuth();

    return () => {
      isActive = false;
    };
  }, []);

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isLoading,
      setUser,
      refreshUser,
      logout,
    }),
    [user, isLoading, setUser, refreshUser, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return context;
}
