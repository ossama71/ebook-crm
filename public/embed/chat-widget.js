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
      position: relative;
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
    @keyframes omniflow-poke-shake {
      0%, 100% { transform: translate3d(0, 0, 0) rotate(0deg); }
      15% { transform: translate3d(-5px, -3px, 0) rotate(-3deg) scale(1.04); }
      30% { transform: translate3d(5px, 2px, 0) rotate(3deg) scale(1.05); }
      45% { transform: translate3d(-4px, -2px, 0) rotate(-2deg) scale(1.04); }
      60% { transform: translate3d(4px, 1px, 0) rotate(2deg) scale(1.03); }
      75% { transform: translate3d(-2px, 0, 0) rotate(-1deg); }
    }
    @keyframes omniflow-ring-pulse {
      0% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.55), 0 10px 25px -5px rgba(0, 0, 0, 0.28); }
      70% { box-shadow: 0 0 0 14px rgba(239, 68, 68, 0), 0 10px 25px -5px rgba(0, 0, 0, 0.28); }
      100% { box-shadow: 0 0 0 0 rgba(239, 68, 68, 0), 0 10px 25px -5px rgba(0, 0, 0, 0.28); }
    }
    #omniflow-chat-btn.omniflow-poked {
      animation: omniflow-poke-shake 0.72s cubic-bezier(0.36, 0.07, 0.19, 0.97) both, omniflow-ring-pulse 1.4s ease-out 2;
    }
    #omniflow-unread-badge {
      display: none;
      position: absolute;
      top: -6px;
      right: -5px;
      min-width: 20px;
      height: 20px;
      padding: 0 5px;
      border-radius: 9999px;
      background: #ef4444;
      color: #ffffff;
      font-size: 11px;
      font-weight: 800;
      line-height: 18px;
      text-align: center;
      border: 2px solid #ffffff;
      box-shadow: 0 4px 10px rgba(239, 68, 68, 0.45);
      pointer-events: none;
    }
    #omniflow-unread-badge.visible {
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    #omniflow-teaser-bubble {
      display: none;
      position: fixed;
      ${position === "bottom-left" ? "left: 16px;" : "right: 16px;"}
      bottom: calc(max(14px, env(safe-area-inset-bottom)) + 58px);
      width: 300px;
      max-width: calc(100vw - 28px);
      background: #ffffff;
      color: #0f172a;
      border-radius: 16px;
      padding: 12px 32px 12px 13px;
      box-shadow: 0 16px 38px -8px rgba(15, 23, 42, 0.3), 0 0 0 1px rgba(15, 23, 42, 0.08);
      border-left: 4px solid ${brandColor};
      z-index: 2147483644;
      cursor: pointer;
      transition: opacity 0.22s ease, transform 0.22s ease;
    }
    #omniflow-teaser-bubble.visible {
      display: block;
      animation: omniflow-poke-shake 0.65s ease both;
    }
    #omniflow-teaser-sender {
      font-size: 11px;
      font-weight: 800;
      color: #475569;
      margin-bottom: 3px;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    #omniflow-teaser-dot {
      width: 7px;
      height: 7px;
      border-radius: 9999px;
      background: #10b981;
      flex-shrink: 0;
    }
    #omniflow-teaser-text {
      font-size: 12.5px;
      line-height: 1.4;
      color: #0f172a;
      font-weight: 500;
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      overflow: hidden;
      word-break: break-word;
    }
    #omniflow-teaser-cta {
      margin-top: 5px;
      font-size: 10.5px;
      font-weight: 700;
      color: ${brandColor};
    }
    #omniflow-teaser-close {
      position: absolute;
      top: 7px;
      right: 7px;
      width: 22px;
      height: 22px;
      border-radius: 9999px;
      border: none;
      background: #f1f5f9;
      color: #475569;
      font-size: 14px;
      line-height: 22px;
      text-align: center;
      cursor: pointer;
      padding: 0;
    }
    #omniflow-teaser-close:hover {
      background: #e2e8f0;
      color: #0f172a;
    }
    #omniflow-chat-window {
      visibility: hidden;
      pointer-events: none;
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
      transition: opacity 0.22s ease, transform 0.22s ease, visibility 0.22s ease;
      opacity: 0;
      transform: translateY(10px) scale(0.98);
    }
    #omniflow-chat-window.open {
      visibility: visible;
      pointer-events: auto;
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
      #omniflow-teaser-bubble {
        left: 12px !important;
        right: 12px !important;
        width: auto !important;
        max-width: none !important;
        bottom: calc(max(12px, env(safe-area-inset-bottom)) + 54px) !important;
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

  // Floating Teaser / Message Preview Bubble (when closed)
  const teaserEl = document.createElement("div");
  teaserEl.id = "omniflow-teaser-bubble";
  teaserEl.setAttribute("role", "button");
  teaserEl.setAttribute("tabindex", "0");

  const teaserCloseBtn = document.createElement("button");
  teaserCloseBtn.id = "omniflow-teaser-close";
  teaserCloseBtn.type = "button";
  teaserCloseBtn.setAttribute("aria-label", "Dismiss message preview");
  teaserCloseBtn.textContent = "×";

  const teaserSenderEl = document.createElement("div");
  teaserSenderEl.id = "omniflow-teaser-sender";
  const teaserDotEl = document.createElement("span");
  teaserDotEl.id = "omniflow-teaser-dot";
  const teaserSenderNameEl = document.createElement("span");
  teaserSenderNameEl.textContent = "Support Specialist";
  teaserSenderEl.appendChild(teaserDotEl);
  teaserSenderEl.appendChild(teaserSenderNameEl);

  const teaserTextEl = document.createElement("div");
  teaserTextEl.id = "omniflow-teaser-text";

  const teaserCtaEl = document.createElement("div");
  teaserCtaEl.id = "omniflow-teaser-cta";
  teaserCtaEl.textContent = "Tap to view & reply →";

  teaserEl.appendChild(teaserCloseBtn);
  teaserEl.appendChild(teaserSenderEl);
  teaserEl.appendChild(teaserTextEl);
  teaserEl.appendChild(teaserCtaEl);

  // Chat Window Frame
  const windowEl = document.createElement("div");
  windowEl.id = "omniflow-chat-window";

  const iframe = document.createElement("iframe");
  iframe.id = "omniflow-chat-iframe";
  iframe.src = `${crmHost}/chat-demo?brandId=${encodeURIComponent(brandId)}&embedded=true${tenantId ? `&tenant=${encodeURIComponent(tenantId)}` : ""}`;
  iframe.title = "PublishFlow Live Chat";
  iframe.setAttribute("allow", "microphone; autoplay; clipboard-write");
  windowEl.appendChild(iframe);

  // Floating Launcher Button
  const btn = document.createElement("button");
  btn.id = "omniflow-chat-btn";
  btn.setAttribute("type", "button");
  btn.setAttribute("aria-label", "Open live chat");

  const btnContent = document.createElement("span");
  btnContent.style.display = "inline-flex";
  btnContent.style.alignItems = "center";
  btnContent.style.gap = "8px";

  const unreadBadge = document.createElement("span");
  unreadBadge.id = "omniflow-unread-badge";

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

  btnContent.innerHTML = chatIconHtml;
  btn.appendChild(btnContent);
  btn.appendChild(unreadBadge);

  let isOpen = false;
  let unreadCount = 0;

  function renderUnreadBadge() {
    if (unreadCount > 0 && !isOpen) {
      unreadBadge.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
      unreadBadge.classList.add("visible");
    } else {
      unreadBadge.classList.remove("visible");
    }
  }

  function hideTeaser() {
    teaserEl.classList.remove("visible");
  }

  function showTeaser(senderName, text) {
    if (isOpen) return;
    teaserSenderNameEl.textContent = senderName || "Publishing Specialist";
    teaserTextEl.textContent = text || "Sent you a new message";
    teaserEl.classList.remove("visible");
    void teaserEl.offsetWidth;
    teaserEl.classList.add("visible");
  }

  function triggerPokeEffect() {
    btn.classList.remove("omniflow-poked");
    void btn.offsetWidth;
    btn.classList.add("omniflow-poked");
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate([180, 70, 180, 70, 140]);
      }
    } catch {}
  }

  function notifyIframeWidgetState() {
    try {
      if (iframe.contentWindow) {
        iframe.contentWindow.postMessage({ type: "omniflow:widget_state", isOpen: isOpen }, "*");
      }
    } catch {}
  }

  function openWidget() {
    if (!isOpen) {
      isOpen = true;
      windowEl.classList.add("open");
      btnContent.innerHTML = closeIconHtml;
    }
    unreadCount = 0;
    renderUnreadBadge();
    hideTeaser();
    notifyIframeWidgetState();
  }

  function closeWidget() {
    if (isOpen) {
      isOpen = false;
      windowEl.classList.remove("open");
      btnContent.innerHTML = chatIconHtml;
    }
    renderUnreadBadge();
    notifyIframeWidgetState();
  }

  btn.addEventListener("click", function () {
    if (isOpen) closeWidget();
    else openWidget();
  });

  teaserCloseBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    hideTeaser();
  });

  teaserEl.addEventListener("click", function () {
    openWidget();
  });

  window.addEventListener("message", function (event) {
    if (!event.data || !event.data.type) return;
    if (event.data.type === "omniflow:incoming_call") {
      openWidget();
      triggerPokeEffect();
    } else if (event.data.type === "omniflow:close_widget") {
      closeWidget();
    } else if (event.data.type === "omniflow:rep_message") {
      if (!isOpen) {
        unreadCount += 1;
        renderUnreadBadge();
        showTeaser(event.data.senderName, event.data.content);
        triggerPokeEffect();
      }
    } else if (event.data.type === "omniflow:poke_visitor") {
      triggerPokeEffect();
      if (event.data.autoOpen !== false) {
        openWidget();
      } else if (!isOpen) {
        unreadCount = Math.max(1, unreadCount);
        renderUnreadBadge();
        showTeaser(event.data.senderName, event.data.content || "Hi! Ready whenever you are.");
      }
    }
  });

  container.appendChild(teaserEl);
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
