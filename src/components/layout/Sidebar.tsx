"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useTabNavigation } from "@/context/TabNavigationContext";
import { useRadarNotifications } from "@/context/RadarNotificationContext";
import { useRealtime } from "@/context/RealtimeContext";
import { useToast } from "@/context/ToastContext";
import { UserRole } from "@/types/auth";
import {
  getSoundState,
  subscribeSoundState,
  toggleSoundMuted,
  unlockAudioManually,
} from "@/utils/audioAlerts";
import { SAAS_NAME } from "@/lib/branding";
import { PublishFlowMark } from "@/components/common/PublishFlowLogo";
import {
  Users,
  MessageSquare,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Loader2,
  Sparkles,
  Crown,
  Shield,
  Zap,
  Megaphone,
  Building2,
  Snowflake,
  Settings,
  Mail,
  BarChart3,
  ShieldCheck,
  Volume2,
  VolumeX,
  FileSignature,
  CreditCard,
  Bell,
  FlaskConical,
} from "lucide-react";

interface NavItem {
  label: string;
  href: string;
  icon: React.ElementType;
  badge?: string;
  badgeColor?: string;
  activeMatch: (path: string) => boolean;
}

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { navigateToTab, isTabActive } = useTabNavigation();
  const [mounted, setMounted] = useState(false);
  const [soundReady, setSoundReady] = useState(false);
  const [soundMuted, setSoundMutedState] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    setMounted(true);
    const initial = getSoundState();
    setSoundReady(initial.ready);
    setSoundMutedState(initial.muted);
    const unsub = subscribeSoundState((next) => {
      setSoundReady(next.ready);
      setSoundMutedState(next.muted);
    });
    return unsub;
  }, []);

  const {
    users,
    currentUser,
    canAccessTab,
    logout,
    agencyName,
    refreshEmployees,
    isMainSidebarCollapsed: collapsed,
    setIsMainSidebarCollapsed: setCollapsed,
  } = useAuth();
  const { totalNotificationCount, activeChatsCount, unreadAppNotificationsCount, unreadEmailsCount, todayFollowupsCount } = useRadarNotifications();
  const { on } = useRealtime();
  const toast = useToast();
  const approvedCount = users.filter(u => u.approvalStatus === "approved").length;
  const pendingTeamCount = users.filter(u => u.approvalStatus === "pending").length;

  useEffect(() => {
    if (currentUser?.role !== "owner") return;
    const unsub = on<{ realFullName?: string; username?: string; status?: string }>("team:pending_updated", (payload) => {
      refreshEmployees();
      if (payload?.realFullName && !payload?.status) {
        toast.info(`New Team Signup: ${payload.realFullName} (@${payload.username || "applicant"}) awaiting approval.`);
      }
    });
    return unsub;
  }, [currentUser?.role, on, refreshEmployees, toast]);

  const navItems: NavItem[] = [
    {
      label: "Chats",
      href: "/dashboard/radar",
      icon: MessageSquare,
      badge: `${activeChatsCount} Active`,
      badgeColor: "bg-sky-100 text-sky-800 border border-sky-200",
      activeMatch: (path: string) => path.startsWith("/dashboard/radar"),
    },
    {
      label: "Notifications",
      href: "/dashboard/notifications",
      icon: Bell,
      badge: unreadAppNotificationsCount > 0 ? `${unreadAppNotificationsCount}` : undefined,
      badgeColor: "bg-rose-500 text-white",
      activeMatch: (path: string) => path.startsWith("/dashboard/notifications"),
    },
    {
      label: "Follow-ups",
      href: "/dashboard/followups",
      icon: CalendarClock,
      badge: `${todayFollowupsCount} Today`,
      badgeColor: "bg-amber-100 text-amber-800 border border-amber-200",
      activeMatch: (path: string) => path.startsWith("/dashboard/followups"),
    },
    {
      label: "Email",
      href: "/dashboard/emails",
      icon: Mail,
      badge: unreadEmailsCount > 0 ? `${unreadEmailsCount} New` : undefined,
      badgeColor: "bg-indigo-600 text-white",
      activeMatch: (path: string) => path.startsWith("/dashboard/emails"),
    },
    {
      label: "Contracts",
      href: "/dashboard/contracts",
      icon: FileSignature,
      activeMatch: (path: string) => path.startsWith("/dashboard/contracts"),
    },
    {
      label: "Payments",
      href: "/dashboard/payments",
      icon: CreditCard,
      activeMatch: (path: string) => path.startsWith("/dashboard/payments"),
    },
    {
      label: "Lead Pool",
      href: "/dashboard/lead-pool",
      icon: Snowflake,
      activeMatch: (path: string) => path.startsWith("/dashboard/lead-pool"),
    },
    {
      label: "Campaigns",
      href: "/dashboard/campaigns",
      icon: Megaphone,
      activeMatch: (path: string) => path.startsWith("/dashboard/campaigns"),
    },
    {
      label: "Analytics",
      href: "/dashboard/analytics",
      icon: BarChart3,
      activeMatch: (path: string) => path.startsWith("/dashboard/analytics"),
    },
    {
      label: "Quality Assurance",
      href: "/dashboard/qa",
      icon: ShieldCheck,
      activeMatch: (path: string) => path.startsWith("/dashboard/qa"),
    },
    {
      label: "Team",
      href: "/dashboard/employees",
      icon: Users,
      badge:
        currentUser?.role === "owner" && pendingTeamCount > 0
          ? `${pendingTeamCount} Pending`
          : `${approvedCount}`,
      badgeColor:
        currentUser?.role === "owner" && pendingTeamCount > 0
          ? "bg-amber-100 text-amber-800 border border-amber-300"
          : "bg-indigo-100 text-indigo-800 border border-indigo-200",
      activeMatch: (path: string) => path.startsWith("/dashboard/employees"),
    },
    {
      label: "Settings",
      href: "/dashboard/settings",
      icon: Settings,
      activeMatch: (path: string) => path.startsWith("/dashboard/settings"),
    },
    {
      label: "Sound Log (Test)",
      href: "/dashboard/sound-test",
      icon: FlaskConical,
      activeMatch: (path: string) => path.startsWith("/dashboard/sound-test"),
    },
  ];

  const getRoleBadge = (role: UserRole | "unassigned") => {
    switch (role) {
      case "owner":
        return (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
            <Crown className="w-2.5 h-2.5 text-amber-600" />
            Owner
          </span>
        );
      case "sales_lead":
        return (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-sky-50 text-sky-800 border border-sky-200">
            <Shield className="w-2.5 h-2.5 text-sky-600" />
            Lead
          </span>
        );
      case "sales_rep":
        return (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
            <Zap className="w-2.5 h-2.5 text-indigo-600" />
            Rep
          </span>
        );
      case "marketer":
        return (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold bg-purple-50 text-purple-800 border border-purple-200">
            <Megaphone className="w-2.5 h-2.5 text-purple-600" />
            Marketer
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <aside
      className={`h-dvh overflow-hidden border-r border-slate-200 bg-white flex flex-col justify-between transition-all duration-300 select-none z-30 shrink-0 shadow-xs relative ${
        collapsed ? "w-16" : "w-60"
      }`}
    >
      {/* 1. Top Section: Logo & Brand + Collapse Button */}
      <div className="px-3 py-[clamp(6px,1.1vh,12px)] border-b border-slate-100 flex items-center justify-between shrink-0">
        {!collapsed ? (
          <div className="flex items-center gap-2.5 min-w-0">
            <PublishFlowMark size={30} />
            <div className="min-w-0 truncate">
              <span className="font-extrabold text-sm tracking-tight text-slate-900 block leading-none truncate">
                {SAAS_NAME}
              </span>
              <span className="text-[10px] text-slate-400 font-medium truncate block mt-0.5">
                {agencyName}
              </span>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="mx-auto cursor-pointer hover:ring-2 hover:ring-indigo-400/40 rounded-xl transition"
            title="Expand sidebar"
          >
            <PublishFlowMark size={30} />
          </button>
        )}

        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className={`p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer ${
            collapsed ? "hidden" : "block"
          }`}
          title="Collapse sidebar"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>

      {/* 2. Middle Navigation Items - Responsive flex distribution without scrollbars */}
      <nav className="pt-2 pb-[clamp(4px,0.9vh,10px)] px-2 flex-1 flex flex-col justify-between gap-[clamp(1px,0.35vh,4px)] min-h-0 overflow-hidden">
        {navItems
          .filter(item => (!mounted ? item.href !== "/dashboard/employees" : canAccessTab(item.href)))
          .map(item => {
          const isActive = isTabActive(item.href);

          return (
            <a
              key={item.href}
              href={item.href}
              onClick={e => {
                if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                navigateToTab(item.href);
              }}
              title={
                collapsed
                  ? `${item.label}${
                      item.href === "/dashboard/radar" && totalNotificationCount > 0
                        ? ` (${totalNotificationCount} new)`
                        : item.href === "/dashboard/emails" && unreadEmailsCount > 0
                        ? ` (${unreadEmailsCount} new)`
                        : ""
                    }`
                  : undefined
              }
              className={`w-full min-w-0 flex-1 min-h-0 max-h-[46px] flex items-center rounded-xl text-[clamp(11px,1.5vh,12px)] font-semibold transition-all group cursor-pointer ${
                collapsed ? "justify-center px-1" : "px-2.5 gap-2"
              } ${
                isActive
                  ? "bg-indigo-50/90 text-indigo-700 shadow-2xs border border-indigo-200/80 font-bold"
                  : "text-slate-600 hover:text-slate-900 hover:bg-slate-100/70"
              }`}
            >
              <div className="relative flex items-center justify-center shrink-0">
                <item.icon
                  className={`w-[clamp(14px,2.1vh,18px)] h-[clamp(14px,2.1vh,18px)] shrink-0 transition-colors ${
                    collapsed ? "mx-auto" : ""
                  } ${
                    isActive ? "text-indigo-600" : "text-slate-500 group-hover:text-slate-800"
                  }`}
                />
                {collapsed && item.href === "/dashboard/radar" && totalNotificationCount > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[15px] h-3.5 px-1 rounded-full bg-rose-500 text-white text-[9px] font-extrabold flex items-center justify-center shadow-xs ring-1 ring-white animate-pulse">
                    {totalNotificationCount > 9 ? "9+" : totalNotificationCount}
                  </span>
                )}
                {collapsed && item.href === "/dashboard/notifications" && unreadAppNotificationsCount > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[15px] h-3.5 px-1 rounded-full bg-rose-500 text-white text-[9px] font-extrabold flex items-center justify-center shadow-xs ring-1 ring-white animate-pulse">
                    {unreadAppNotificationsCount > 9 ? "9+" : unreadAppNotificationsCount}
                  </span>
                )}
                {collapsed && item.href === "/dashboard/emails" && unreadEmailsCount > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[15px] h-3.5 px-1 rounded-full bg-indigo-600 text-white text-[9px] font-extrabold flex items-center justify-center shadow-xs ring-1 ring-white">
                    {unreadEmailsCount > 9 ? "9+" : unreadEmailsCount}
                  </span>
                )}
              </div>
              {!collapsed && (
                <div className="flex-1 flex items-center justify-between min-w-0 gap-1">
                  <span className="truncate">{item.label}</span>
                  {item.href === "/dashboard/radar" && totalNotificationCount > 0 ? (
                    <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-rose-500 text-white shadow-2xs animate-pulse shrink-0">
                      {totalNotificationCount} new
                    </span>
                  ) : item.badge && (
                    <span
                      className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${item.badgeColor}`}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
              )}
            </a>
          );
        })}
      </nav>

      {/* Sound Mute / Audio Alert Control */}
      {mounted && (
        <div className="px-2 pb-[clamp(3px,0.6vh,6px)] shrink-0">
          {soundMuted ? (
            <button
              type="button"
              onClick={() => toggleSoundMuted()}
              title="Sounds are muted — click to unmute notification alerts"
              className={`w-full flex items-center rounded-xl text-[11px] font-semibold transition active:scale-[0.98] cursor-pointer text-rose-700 bg-rose-50/80 hover:bg-rose-100 border border-rose-200/80 ${
                collapsed ? "justify-center p-[clamp(5px,0.9vh,8px)]" : "px-3 py-[clamp(4px,0.8vh,6px)] justify-between gap-2"
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <VolumeX className="w-[clamp(13px,1.9vh,15px)] h-[clamp(13px,1.9vh,15px)] text-rose-600 shrink-0" />
                {!collapsed && <span className="truncate">Sound Muted</span>}
              </div>
              {!collapsed && (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-white text-rose-700 border border-rose-200 shrink-0">
                  Unmute
                </span>
              )}
            </button>
          ) : !soundReady ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => unlockAudioManually()}
                title="Click once to unlock browser notification chimes"
                className={`flex-1 min-w-0 flex items-center rounded-xl text-[11px] font-semibold transition active:scale-[0.98] cursor-pointer text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 ${
                  collapsed ? "justify-center p-[clamp(5px,0.9vh,8px)]" : "px-2.5 py-[clamp(4px,0.8vh,6px)] gap-1.5"
                }`}
              >
                <Volume2 className="w-[clamp(13px,1.9vh,15px)] h-[clamp(13px,1.9vh,15px)] text-amber-600 shrink-0 animate-pulse" />
                {!collapsed && <span className="truncate">Enable Sound</span>}
              </button>
              {!collapsed && (
                <button
                  type="button"
                  onClick={() => toggleSoundMuted()}
                  title="Mute all notification sounds"
                  className="p-[clamp(5px,0.8vh,7px)] rounded-xl border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 transition active:scale-[0.96] cursor-pointer shrink-0"
                >
                  <VolumeX className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => toggleSoundMuted()}
              title="Notification sound active — click to mute all sounds"
              className={`w-full flex items-center rounded-xl text-[11px] font-semibold transition active:scale-[0.98] cursor-pointer text-emerald-700 bg-emerald-50/75 hover:bg-emerald-100/80 border border-emerald-200/80 ${
                collapsed ? "justify-center p-[clamp(5px,0.9vh,8px)]" : "px-3 py-[clamp(4px,0.8vh,6px)] justify-between gap-2"
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Volume2 className="w-[clamp(13px,1.9vh,15px)] h-[clamp(13px,1.9vh,15px)] text-emerald-600 shrink-0" />
                {!collapsed && <span className="truncate">Sound On</span>}
              </div>
              {!collapsed && (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-white/90 text-slate-600 border border-emerald-200/80 shrink-0">
                  Mute
                </span>
              )}
            </button>
          )}
        </div>
      )}

      {/* Collapse button when collapsed */}
      {collapsed && (
        <div className="px-2 py-[clamp(3px,0.7vh,8px)] border-t border-slate-100 text-center shrink-0">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition mx-auto cursor-pointer"
            title="Expand sidebar"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 3. Bottom Section: Clean Account Row & Direct Sign Out */}
      {mounted && currentUser ? (
        <div className="px-2 py-[clamp(6px,1vh,10px)] border-t border-slate-100 shrink-0 space-y-1.5">
          <div
            className={`flex items-center gap-2.5 px-1.5 py-1 rounded-xl ${
              collapsed ? "justify-center" : ""
            }`}
          >
            <div
              className="w-[clamp(26px,3.6vh,30px)] h-[clamp(26px,3.6vh,30px)] rounded-full bg-gradient-to-tr from-indigo-600 to-sky-500 text-white flex items-center justify-center text-[11px] font-bold shrink-0 shadow-2xs"
              title={currentUser.realFullName}
            >
              {currentUser.realFullName
                .split(" ")
                .map(n => n[0])
                .join("")
                .slice(0, 2)}
            </div>

            {!collapsed && (
              <div className="flex-1 min-w-0 flex items-center justify-between gap-1.5">
                <span className="font-bold text-slate-900 text-xs truncate">
                  {currentUser.realFullName}
                </span>
                {getRoleBadge(currentUser.role)}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={isSigningOut}
            onClick={async () => {
              if (isSigningOut) return;
              setIsSigningOut(true);
              await logout();
              if (typeof window !== "undefined") {
                window.location.replace("/login");
              } else {
                router.replace("/login");
              }
            }}
            title="Sign Out"
            className={`w-full flex items-center rounded-xl text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200/80 font-bold transition cursor-pointer text-xs disabled:opacity-70 disabled:cursor-wait ${
              collapsed ? "justify-center p-2" : "px-2.5 py-1.5 gap-2"
            }`}
          >
            {isSigningOut ? (
              <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
            ) : (
              <LogOut className="w-3.5 h-3.5 shrink-0" />
            )}
            {!collapsed && <span>{isSigningOut ? "Signing out..." : "Sign Out"}</span>}
          </button>
        </div>
      ) : (
        <div className="p-2.5 border-t border-slate-100">
          <div className="flex items-center gap-2.5 p-1.5 animate-pulse">
            <div className="w-8 h-8 rounded-full bg-slate-200 shrink-0" />
            {!collapsed && (
              <div className="flex-1 space-y-1.5">
                <div className="h-2.5 bg-slate-200 rounded w-20" />
                <div className="h-2 bg-slate-100 rounded w-14" />
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
