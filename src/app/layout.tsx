import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/context/ToastContext";
import { AuthProvider } from "@/context/AuthContext";
import { TabNavigationProvider } from "@/context/TabNavigationContext";
import { RealtimeProvider } from "@/context/RealtimeContext";
import { VoiceCallProvider } from "@/context/VoiceCallContext";
import { RadarNotificationProvider } from "@/context/RadarNotificationContext";
import { AppShell } from "@/components/layout/AppShell";

import { SAAS_NAME, SAAS_SLOGAN } from "@/lib/branding";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: `${SAAS_NAME} — ${SAAS_SLOGAN}`,
  description:
    "AI Powered Sales Solution for Self Publishing Agency. Increase sales team productivity, boost conversion rates, and collect deposits faster.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full">
      <body className="bg-slate-50 text-slate-900 h-[100dvh] overflow-hidden flex flex-col antialiased">
        <ToastProvider>
          <AuthProvider>
            <RealtimeProvider>
              <VoiceCallProvider>
                <TabNavigationProvider>
                  <RadarNotificationProvider>
                    <AppShell>{children}</AppShell>
                  </RadarNotificationProvider>
                </TabNavigationProvider>
              </VoiceCallProvider>
            </RealtimeProvider>
          </AuthProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
