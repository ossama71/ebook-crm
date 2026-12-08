"use client";

import React, { useEffect } from "react";
import { getFriendlyErrorMessage } from "@/lib/clientError";

export default function GlobalErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[Global Application Error]:", error);
  }, [error]);

  const friendlyMessage = getFriendlyErrorMessage(
    error,
    "The application encountered an unexpected error. Please reload the page to continue."
  );

  return (
    <html lang="en">
      <body className="bg-slate-50 text-slate-900 min-h-screen flex items-center justify-center p-6 font-sans antialiased">
        <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 shadow-xl p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 mx-auto flex items-center justify-center font-black text-xl">
            !
          </div>
          <h1 className="text-lg font-extrabold text-slate-900">Application Error</h1>
          <p className="text-xs text-slate-600 leading-relaxed">{friendlyMessage}</p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
            >
              Reload Page
            </button>
            <button
              type="button"
              onClick={() => reset()}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer"
            >
              Try Again
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
