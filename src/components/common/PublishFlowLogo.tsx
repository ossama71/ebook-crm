"use client";

import React from "react";

interface PublishFlowLogoProps {
  size?: number;
  showText?: boolean;
  dark?: boolean;
  subtitle?: string;
}

/**
 * Custom PublishFlow SVG emblem combining an open book silhouette with an upward sales flow trajectory.
 */
export function PublishFlowMark({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="pf-bg-grad" x1="2" y1="2" x2="38" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4F46E5" />
          <stop offset="55%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#10B981" />
        </linearGradient>
        <linearGradient id="pf-page-grad" x1="10" y1="12" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#E0F2FE" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="11" fill="url(#pf-bg-grad)" />
      <rect x="2.5" y="2.5" width="35" height="35" rx="10.5" stroke="#FFFFFF" strokeOpacity="0.22" />
      {/* Open Book Pages */}
      <path
        d="M9.5 13.5C13 11.8 17 12.2 20 14.5C23 12.2 27 11.8 30.5 13.5V26.5C27 24.9 23.2 25.3 20 27.5C16.8 25.3 13 24.9 9.5 26.5V13.5Z"
        fill="url(#pf-page-grad)"
        fillOpacity="0.95"
      />
      {/* Spine Center Accent */}
      <path d="M20 14.5V27.5" stroke="#4F46E5" strokeOpacity="0.35" strokeWidth="1.4" strokeLinecap="round" />
      {/* Rising Revenue Flow Arrow */}
      <path
        d="M14 21.5L18.5 17L21.5 19.6L28.5 12.6"
        stroke="#0F172A"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M24.8 12.4H28.8V16.4"
        stroke="#0F172A"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PublishFlowLogo({
  size = 36,
  showText = true,
  dark = false,
  subtitle,
}: PublishFlowLogoProps) {
  return (
    <div className="inline-flex items-center gap-2.5 min-w-0">
      <PublishFlowMark size={size} />
      {showText && (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className={`font-black tracking-tight leading-none truncate ${
                dark ? "text-white text-base sm:text-lg" : "text-slate-900 text-sm"
              }`}
            >
              Publish<span className={dark ? "text-sky-400" : "text-indigo-600"}>Flow</span>
            </span>
          </div>
          {subtitle && (
            <span
              className={`block truncate mt-0.5 font-medium ${
                dark ? "text-[11px] text-slate-400" : "text-[10px] text-slate-500"
              }`}
            >
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
