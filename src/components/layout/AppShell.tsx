"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { Sidebar } from "@/components/layout/Sidebar";
import { DashboardTabsContainer } from "@/components/layout/DashboardTabsContainer";

import { useTabNavigation } from "@/context/TabNavigationContext";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { navigateToTab } = useTabNavigation();
  const [isNavigating, setIsNavigating] = React.useState(false);
  const prevPathnameRef = React.useRef(pathname);

  // When pathname changes externally (e.g. going to /login), complete the navigation progress
  React.useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      setIsNavigating(true);
      const timer = setTimeout(() => setIsNavigating(false), 150);
      return () => clearTimeout(timer);
    }
  }, [pathname]);

  // Intercept click on any /dashboard links to perform instant 0ms client-side tab switching
  // This completely eliminates Next.js dev-server compilation pauses on tab clicks!
  React.useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      // Don't intercept if modifier keys are pressed (Cmd/Ctrl/Shift to open in new tab or right/middle click)
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
      const target = (e.target as HTMLElement)?.closest("a");
      if (!target) return;
      const href = target.getAttribute("href");
      if (
        href &&
        href.startsWith("/dashboard") &&
        !href.startsWith("#") &&
        target.target !== "_blank"
      ) {
        e.preventDefault();
        navigateToTab(href);
      }
    };

    document.addEventListener("click", handleDocumentClick, { capture: true });
    return () => document.removeEventListener("click", handleDocumentClick, { capture: true });
  }, [navigateToTab]);

  const isAuthOrLandingPage =
    pathname === "/" ||
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname.startsWith("/control-panel-apq684") ||
    pathname.startsWith("/pay/");
  const isPublicStandalonePage =
    pathname === "/chat-demo" ||
    pathname.startsWith("/chat-demo/") ||
    pathname.startsWith("/chat/") ||
    pathname.startsWith("/embed/") ||
    pathname.startsWith("/public/");

  if (isAuthOrLandingPage) {
    return (
      <div className="h-screen w-screen overflow-y-auto bg-slate-950 flex flex-col">
        {children}
      </div>
    );
  }

  if (isPublicStandalonePage) {
    return (
      <div className="h-screen w-screen overflow-hidden bg-slate-950 flex flex-col">
        {children}
      </div>
    );
  }

  const isDashboard = pathname.startsWith("/dashboard");

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 relative">
      {/* Top Instant Navigation Progress Bar */}
      {isNavigating && (
        <div className="fixed top-0 left-0 right-0 h-0.5 z-50 overflow-hidden pointer-events-none">
          <div className="h-full bg-gradient-to-r from-indigo-500 via-sky-400 to-indigo-600 animate-pulse w-full transition-all duration-300" />
        </div>
      )}

      <Sidebar />
      {isDashboard ? (
        <DashboardTabsContainer pathname={pathname} fallbackChildren={children} />
      ) : (
        <main className="flex-1 h-full overflow-y-auto p-2.5 sm:p-3 md:p-3.5 bg-slate-50">
          {children}
        </main>
      )}
    </div>
  );
}
