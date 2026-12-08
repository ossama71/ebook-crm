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
      ${position === "bottom-left" ? "left: 20px;" : "right: 20px;"}
      bottom: 20px;
      z-index: 2147483640;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    #omniflow-chat-btn {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 12px 18px;
      border-radius: 9999px;
      background-color: ${brandColor};
      color: #ffffff;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.25), 0 8px 10px -6px rgba(0, 0, 0, 0.1);
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      border: none;
      outline: none;
    }
    #omniflow-chat-btn:hover {
      transform: scale(1.04);
      filter: brightness(1.08);
      box-shadow: 0 14px 28px -4px rgba(0, 0, 0, 0.3);
    }
    #omniflow-chat-btn:active {
      transform: scale(0.97);
    }
    #omniflow-chat-window {
      display: none;
      position: fixed;
      ${position === "bottom-left" ? "left: 20px;" : "right: 20px;"}
      bottom: 78px;
      width: 410px;
      max-width: calc(100vw - 32px);
      height: 620px;
      max-height: calc(100vh - 100px);
      border-radius: 20px;
      box-shadow: 0 20px 45px -10px rgba(0, 0, 0, 0.35), 0 0 0 1px rgba(0, 0, 0, 0.08);
      overflow: hidden;
      z-index: 2147483645;
      background: #ffffff;
      transition: opacity 0.25s ease, transform 0.25s ease;
      opacity: 0;
      transform: translateY(12px) scale(0.98);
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
    @media (max-width: 480px) {
      #omniflow-chat-window {
        right: 0 !important;
        left: 0 !important;
        bottom: 0 !important;
        width: 100vw !important;
        max-width: 100vw !important;
        height: 100vh !important;
        max-height: 100vh !important;
        border-radius: 0 !important;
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
    if (event.data && event.data.type === "omniflow:incoming_call") {
      if (!isOpen) {
        isOpen = true;
        windowEl.classList.add("open");
        btn.innerHTML = closeIconHtml;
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
