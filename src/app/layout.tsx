import type { Metadata, Viewport } from "next";
import "./globals.css";
import { UserProvider } from "@/lib/client/user-context";
import { AppHeader } from "@/components/app-header";

export const metadata: Metadata = {
  title: "Hey Go Go",
  description: "A local fitness workout app for scheduling, tracking, and progressing through workouts.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[var(--background)] text-[var(--foreground)] antialiased">
        <UserProvider>
          <AppHeader />
          <main className="mx-auto w-full max-w-5xl px-4 py-6 pb-20 md:pb-10">{children}</main>
        </UserProvider>
      </body>
    </html>
  );
}
