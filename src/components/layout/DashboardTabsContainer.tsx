"use client";

import React, { useState, useEffect } from "react";
import dynamic from "next/dynamic";
import { useTabNavigation, normalizeTabKey } from "@/context/TabNavigationContext";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";

// Clean, subtle Skeleton Fallback for initial bundle load
function TabLoadingFallback({ title }: { title: string }) {
  return (
    <div className="flex-1 h-full flex flex-col items-center justify-center p-8 bg-slate-50 animate-in fade-in">
      <div className="w-8 h-8 rounded-full border-2 border-indigo-600 border-t-transparent animate-spin mb-2" />
      <p className="text-xs font-semibold text-slate-700">Loading {title}...</p>
    </div>
  );
}

// Dynamically import all 9 dashboard pages with ssr: false for fast code-splitting
const RadarTab = dynamic(() => import("@/app/dashboard/radar/page"), {
  ssr: false,
  loading: () => <TabLoadingFallback title="Chats & Radar" />,
});

const FollowupsTab = dynamic(() => import("@/app/dashboard/followups/page"), {
  ssr: false,
  loading: () => <TabLoadingFallback title="Follow-ups" />,
});

const LeadPoolTab = dynamic(() => import("@/app/dashboard/lead-pool/page"), {
  ssr: false,
  loading: () => <TabLoadingFallback title="Cold Lead Pool" />,
});

const EmailsTab = dynamic(() => import("@/app/dashboard/emails/page"), {
  ssr: false,
  loading: () => <TabLoadingFallback title="Emails" />,
});

const ContractsTab = dynamic(() => import("@/app/dashboard/contracts/page"), {
  ssr: false,
  loading: () => <TabLoadingFallback title="Contracts" />,
});

const PaymentsTab = dynamic(() => import("@/app/dashboard/payments/page"), {
  ssr: false,
  loading: () => <TabLoadingFallback title="Payments" />,
});

const CampaignsTab = dynamic(() => import("@/app/dashboard/campaigns/page"), {
  ssr: false,
  loading: () => <TabLoadingFallback title="Campaigns" />,
});

const EmployeesTab = dynamic(() => import("@/app/dashboard/employees/page"), {
  ssr: false,
  loading: () => <TabLoadingFallback title="Team & Staff Roster" />,
});

const AnalyticsTab = dynamic(() => import("@/app/dashboard/analytics/page"), {
  ssr: false,
  loading: () => <TabLoadingFallback title="Analytics" />,
});

const QATab = dynamic(() => import("@/app/dashboard/qa/page"), {
  ssr: false,
  loading: () => <TabLoadingFallback title="Quality Assurance" />,
});

const NotificationsTab = dynamic(() => import("@/app/dashboard/notifications/page"), {
  ssr: false,
  loading: () => <TabLoadingFallback title="Notifications" />,
});

const SettingsTab = dynamic(() => import("@/app/dashboard/settings/page"), {
  ssr: false,
  loading: () => <TabLoadingFallback title="Settings" />,
});

const SoundTestTab = dynamic(() => import("@/app/dashboard/sound-test/page"), {
  ssr: false,
  loading: () => <TabLoadingFallback title="Sound Log" />,
});

interface TabConfig {
  component: React.ComponentType;
  isFullBleed: boolean;
  title: string;
}

const TABS: Record<string, TabConfig> = {
  "/dashboard/radar": { component: RadarTab, isFullBleed: true, title: "Chats & Radar" },
  "/dashboard/followups": { component: FollowupsTab, isFullBleed: false, title: "Follow-ups" },
  "/dashboard/lead-pool": { component: LeadPoolTab, isFullBleed: false, title: "Cold Pool" },
  "/dashboard/emails": { component: EmailsTab, isFullBleed: false, title: "Emails" },
  "/dashboard/contracts": { component: ContractsTab, isFullBleed: false, title: "Contracts" },
  "/dashboard/payments": { component: PaymentsTab, isFullBleed: false, title: "Payments" },
  "/dashboard/campaigns": { component: CampaignsTab, isFullBleed: false, title: "Campaigns" },
  "/dashboard/employees": { component: EmployeesTab, isFullBleed: false, title: "Team" },
  "/dashboard/analytics": { component: AnalyticsTab, isFullBleed: false, title: "Analytics" },
  "/dashboard/qa": { component: QATab, isFullBleed: false, title: "QA" },
  "/dashboard/notifications": { component: NotificationsTab, isFullBleed: false, title: "Notifications" },
  "/dashboard/settings": { component: SettingsTab, isFullBleed: false, title: "Settings" },
  "/dashboard/sound-test": { component: SoundTestTab, isFullBleed: false, title: "Sound Log (Test)" },
};

export function DashboardTabsContainer({
  pathname: _pathname,
  fallbackChildren,
}: {
  pathname?: string;
  fallbackChildren: React.ReactNode;
}) {
  const { activeTab } = useTabNavigation();
  const currentTabKey = normalizeTabKey(activeTab);

  // Pre-warm all 9 tabs in the background so that clicking any tab is instantaneous
  useEffect(() => {
    const prewarm = async () => {
      try {
        await Promise.all([
          import("@/app/dashboard/radar/page"),
          import("@/app/dashboard/followups/page"),
          import("@/app/dashboard/lead-pool/page"),
          import("@/app/dashboard/emails/page"),
          import("@/app/dashboard/contracts/page"),
          import("@/app/dashboard/payments/page"),
          import("@/app/dashboard/campaigns/page"),
          import("@/app/dashboard/employees/page"),
          import("@/app/dashboard/analytics/page"),
          import("@/app/dashboard/qa/page"),
          import("@/app/dashboard/notifications/page"),
          import("@/app/dashboard/settings/page"),
        ]);
      } catch {
        // ignore background prewarm errors
      }
    };
    prewarm();
  }, []);

  // Track visited tabs in state. Once mounted, a tab stays alive in DOM (display: none when inactive)
  const [visitedTabs, setVisitedTabs] = useState<string[]>(() => {
    if (TABS[currentTabKey]) {
      return [currentTabKey];
    }
    return ["/dashboard/radar"];
  });

  // When active tab changes, add it to visited tabs immediately
  useEffect(() => {
    if (TABS[currentTabKey]) {
      setVisitedTabs(prev => {
        if (!prev.includes(currentTabKey)) {
          return [...prev, currentTabKey];
        }
        return prev;
      });
    }
  }, [currentTabKey]);

  const isKnownTab = Boolean(TABS[currentTabKey]);

  return (
    <>
      {visitedTabs.map(tabKey => {
        const config = TABS[tabKey];
        if (!config) return null;
        const Component = config.component;
        const isActive = tabKey === currentTabKey;

        return (
          <div
            key={tabKey}
            className={
              isActive
                ? config.isFullBleed
                  ? "flex-1 min-w-0 h-full overflow-hidden bg-slate-100 flex flex-col"
                  : "flex-1 min-w-0 h-full overflow-y-auto p-2.5 sm:p-3 md:p-3.5 bg-slate-50"
                : "hidden"
            }
            style={{ display: isActive ? undefined : "none" }}
          >
            <ErrorBoundary fallbackTitle={`${config.title} View`}>
              <Component />
            </ErrorBoundary>
          </div>
        );
      })}

      {/* Fallback for any unknown / dynamic dashboard sub-route */}
      {!isKnownTab && (
        <main className="flex-1 h-full overflow-y-auto p-2.5 sm:p-3 md:p-3.5 bg-slate-50">
          <ErrorBoundary fallbackTitle="Dashboard View">{fallbackChildren}</ErrorBoundary>
        </main>
      )}
    </>
  );
}
