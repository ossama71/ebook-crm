/**
 * OmniFlow Live Chat Embed Widget
 * Standalone, zero-dependency widget loader for WordPress, Webflow, Shopify, or custom HTML.
 */
(function () {
  "use strict";

  if (window.__OmniFlowChatLoaded) return;
  window.__OmniFlowChatLoaded = true;

  const currentScript = document.currentScript;
  const brandId = (currentScript && currentScript.getAttribute("data-brand-id")) || window.OmniChatBrandId || "brand-apex";
  const tenantId = (currentScript && currentScript.getAttribute("data-tenant")) || window.OmniChatTenantId || "";
  const brandColor = (currentScript && currentScript.getAttribute("data-color")) || window.OmniChatColor || "#4f46e5";
  const position = (currentScript && currentScript.getAttribute("data-position")) || "bottom-right";

  let crmHost = "http://localhost:3000";
  if (currentScript && currentScript.src) {
    try {
      crmHost = new URL(currentScript.src).origin;
    } catch (e) {
      crmHost = window.location.origin;
    }
  }

  // Inject Stylesheet
  const style = document.createElement("style");
  style.textContent = `
    #omniflow-widget-container {
      position: fixed;
      ${position === "bottom-left" ? "left: 16px;" : "right: 16px;"}
      bottom: max(14px, env(safe-area-inset-bottom));
      z-index: 2147483640;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      box-sizing: border-box;
    }
    #omniflow-widget-container *, #omniflow-widget-container *::before, #omniflow-widget-container *::after {
      box-sizing: border-box;
    }
    #omniflow-chat-btn {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 11px 16px;
      border-radius: 9999px;
      background-color: ${brandColor};
      color: #ffffff;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.28), 0 8px 10px -6px rgba(0, 0, 0, 0.14);
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      border: none;
      outline: none;
    }
    #omniflow-chat-btn:hover {
      transform: scale(1.04);
      filter: brightness(1.08);
      box-shadow: 0 14px 28px -4px rgba(0, 0, 0, 0.32);
    }
    #omniflow-chat-btn:active {
      transform: scale(0.97);
    }
    #omniflow-chat-window {
      display: none;
      position: fixed;
      ${position === "bottom-left" ? "left: 16px;" : "right: 16px;"}
      bottom: calc(max(14px, env(safe-area-inset-bottom)) + 56px);
      width: 392px;
      max-width: calc(100vw - 32px);
      height: min(600px, calc(100dvh - 104px));
      max-height: calc(100vh - 96px);
      border-radius: 20px;
      box-shadow: 0 22px 48px -12px rgba(15, 23, 42, 0.38), 0 0 0 1px rgba(15, 23, 42, 0.08);
      overflow: hidden;
      z-index: 2147483645;
      background: #ffffff;
      transition: opacity 0.22s ease, transform 0.22s ease;
      opacity: 0;
      transform: translateY(10px) scale(0.98);
    }
    #omniflow-chat-window.open {
      display: block;
      opacity: 1;
      transform: translateY(0) scale(1);
    }
    #omniflow-chat-iframe {
      width: 100%;
      height: 100%;
      border: none;
      display: block;
    }
    @media (max-width: 640px) {
      #omniflow-widget-container {
        ${position === "bottom-left" ? "left: 12px;" : "right: 12px;"}
        bottom: max(12px, env(safe-area-inset-bottom));
      }
      #omniflow-chat-btn {
        padding: 10px 14px;
        font-size: 12.5px;
      }
      #omniflow-chat-window {
        left: 10px !important;
        right: 10px !important;
        width: auto !important;
        max-width: none !important;
        bottom: calc(max(12px, env(safe-area-inset-bottom)) + 52px) !important;
        height: min(520px, calc(100dvh - 108px)) !important;
        max-height: calc(100vh - 100px) !important;
        border-radius: 18px !important;
      }
    }
  `;
  document.head.appendChild(style);

  // Widget Root Container
  const container = document.createElement("div");
  container.id = "omniflow-widget-container";

  // Chat Window Frame
  const windowEl = document.createElement("div");
  windowEl.id = "omniflow-chat-window";

  const iframe = document.createElement("iframe");
  iframe.id = "omniflow-chat-iframe";
  iframe.src = `${crmHost}/chat-demo?brandId=${encodeURIComponent(brandId)}&embedded=true${tenantId ? `&tenant=${encodeURIComponent(tenantId)}` : ""}`;
  iframe.title = "OmniFlow Live Chat";
  iframe.setAttribute("allow", "microphone; autoplay; clipboard-write");
  windowEl.appendChild(iframe);

  // Floating Launcher Button
  const btn = document.createElement("button");
  btn.id = "omniflow-chat-btn";
  btn.setAttribute("type", "button");
  btn.setAttribute("aria-label", "Open live chat");

  const chatIconHtml = `
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
    </svg>
    <span id="omniflow-btn-text">Chat with Us</span>
  `;

  const closeIconHtml = `
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <line x1="18" y1="6" x2="6" y2="18"></line>
      <line x1="6" y1="6" x2="18" y2="18"></line>
    </svg>
    <span id="omniflow-btn-text">Close</span>
  `;

  btn.innerHTML = chatIconHtml;

  let isOpen = false;
  btn.addEventListener("click", function () {
    isOpen = !isOpen;
    if (isOpen) {
      windowEl.classList.add("open");
      btn.innerHTML = closeIconHtml;
    } else {
      windowEl.classList.remove("open");
      btn.innerHTML = chatIconHtml;
    }
  });

  window.addEventListener("message", function (event) {
    if (!event.data) return;
    if (event.data.type === "omniflow:incoming_call") {
      if (!isOpen) {
        isOpen = true;
        windowEl.classList.add("open");
        btn.innerHTML = closeIconHtml;
      }
    } else if (event.data.type === "omniflow:close_widget") {
      if (isOpen) {
        isOpen = false;
        windowEl.classList.remove("open");
        btn.innerHTML = chatIconHtml;
      }
    }
  });

  container.appendChild(windowEl);
  container.appendChild(btn);

  if (document.body) {
    document.body.appendChild(container);
  } else {
    document.addEventListener("DOMContentLoaded", function () {
      document.body.appendChild(container);
    });
  }
})();
