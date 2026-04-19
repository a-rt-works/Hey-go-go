"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useUser } from "@/lib/client/user-context";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Dumbbell, History, ListChecks, User as UserIcon } from "lucide-react";

const navItems = [
  { href: "/", label: "Home", icon: Dumbbell },
  { href: "/workouts", label: "Workouts", icon: ListChecks },
  { href: "/history", label: "History", icon: History },
  { href: "/exercises", label: "Exercises", icon: Dumbbell },
];

export function AppHeader() {
  const { activeUser, setActiveUser } = useUser();
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b bg-[var(--background)]/80 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-5xl items-center gap-4 px-4">
        <Link href="/" className="flex items-center gap-2 font-bold text-lg">
          <Dumbbell className="h-5 w-5" />
          <span>Hey Go Go</span>
        </Link>
        <nav className="hidden md:flex items-center gap-1 ml-6">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-[var(--secondary)] text-[var(--secondary-foreground)]"
                    : "text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--accent)]"
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {activeUser ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setActiveUser(null)}
              className="gap-2"
              title="Switch user"
            >
              <span
                className="inline-flex h-6 w-6 items-center justify-center rounded-full text-sm"
                style={{ backgroundColor: activeUser.color, color: "white" }}
              >
                {activeUser.avatar ?? activeUser.name.charAt(0)}
              </span>
              <span className="hidden sm:inline">{activeUser.name}</span>
            </Button>
          ) : (
            <Button variant="outline" size="sm" className="gap-2" asChild>
              <Link href="/">
                <UserIcon className="h-4 w-4" /> Select user
              </Link>
            </Button>
          )}
        </div>
      </div>
      {/* Mobile bottom-nav shown on small screens */}
      <nav className="md:hidden border-t bg-[var(--background)]">
        <ul className="mx-auto flex max-w-5xl">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
            return (
              <li key={item.href} className="flex-1">
                <Link
                  href={item.href}
                  className={cn(
                    "flex flex-col items-center justify-center gap-1 py-2 text-xs font-medium",
                    active ? "text-[var(--primary)]" : "text-[var(--muted-foreground)]"
                  )}
                >
                  <Icon className="h-5 w-5" />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </header>
  );
}
