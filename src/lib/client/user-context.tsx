"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { User } from "@/lib/types";

interface UserContextValue {
  users: User[];
  activeUser: User | null;
  setActiveUser: (u: User | null) => void;
  loading: boolean;
}

const UserContext = createContext<UserContextValue | undefined>(undefined);

const STORAGE_KEY = "heygogo:activeUserId";

export function UserProvider({ children }: { children: ReactNode }) {
  const [users, setUsers] = useState<User[]>([]);
  const [activeUser, setActiveUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/users")
      .then((r) => r.json())
      .then((data: { users: User[] }) => {
        if (cancelled) return;
        setUsers(data.users);
        const stored = typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
        const match = stored ? data.users.find((u) => u.id === stored) : null;
        setActiveUserState(match ?? null);
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const setActiveUser = (u: User | null) => {
    setActiveUserState(u);
    if (typeof window === "undefined") return;
    if (u) localStorage.setItem(STORAGE_KEY, u.id);
    else localStorage.removeItem(STORAGE_KEY);
  };

  return (
    <UserContext.Provider value={{ users, activeUser, setActiveUser, loading }}>
      {children}
    </UserContext.Provider>
  );
}

export function useUser() {
  const ctx = useContext(UserContext);
  if (!ctx) throw new Error("useUser must be used within a UserProvider");
  return ctx;
}
