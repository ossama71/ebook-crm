/**
 * ============================================================================
 * CENTRALIZED AI PROMPTS & PROMPT BUILDERS (`src/lib/aiPrompts.ts`)
 * ============================================================================
 *
 * BRIEFING FOR THE TEAM / ADMIN:
 * Every AI feature in this CRM pulls its prompt instructions from this file.
 * If you ever want to change how the AI writes, thinks, formats summaries,
 * or pitches services, edit the strings or builder functions below and save.
 *
 * HOW PROMPTS WORK IN THIS APP:
 * 1. `systemPrompt`: Sets the AI's role, tone, rules, and output format
 *    (sent as `systemInstruction` to Gemini / `system` role to OpenAI & Claude).
 * 2. User `prompt` (built by functions like `buildChatSummaryPrompt`): Sends
 *    the live CRM context (transcript, brand name, lead info, etc.) for that task.
 *
 * IMPORTANT SAFETY NOTE WHEN EDITING:
 * - Features marked with `JSON OUTPUT REQUIRED` parse the AI response with
 *   `JSON.parse(...)`. You can freely change the writing style, level of detail,
 *   tone, or bullet rules, as long as you keep the required JSON field names!
 * ============================================================================
 */

// ---------------------------------------------------------------------------
// 1. GLOBAL CRM ASSISTANT SYSTEM PROMPT
// ---------------------------------------------------------------------------
// Used by:
// - `src/lib/ai.ts` (when no custom system prompt override is saved in DB)
// - `src/app/api/ai/assist/route.ts` (general AI assist endpoint)
//
// Purpose:
// Sets the baseline voice for any general AI assistance across the CRM so the
// AI acts like a sharp, ethical book publishing & sales consultant.
// ---------------------------------------------------------------------------
export const DEFAULT_CRM_SYSTEM_PROMPT =
  "You are a sharp, ethical sales & editorial assistant inside an agency publishing CRM. Write naturally, concisely, and always maintain the active brand identity and rep pseudonym.";

// ---------------------------------------------------------------------------
// 2. SETTINGS CONNECTION TEST PROMPT
// ---------------------------------------------------------------------------
// Used by:
// - `src/app/api/ai/test/route.ts` ("Test AI Connection" button in Settings)
//
// Purpose:
// Sends a tiny, low-token health check prompt to verify your API key & model.
// Keep this short so connection tests cost virtually nothing.
// ---------------------------------------------------------------------------
export const AI_CONNECTION_TEST_PROMPT =
  "Reply with a brief confirmation that the CRM AI connection is active.";

// ---------------------------------------------------------------------------
// 3. AUTOMATIC CHAT SUMMARIZER PROMPTS (Runs When Conversation Ends)
// ---------------------------------------------------------------------------
// Used by:
// - `src/lib/chatSummarizer.ts` -> called automatically when a chat is resolved
//   or when a live chat visitor ends their session.
// - UI viewer: 3-dots menu -> "Chat Summary" modal (`ChatSummaryModal.tsx`).
//
// NOTE: There is intentionally NO manual "Regenerate" button in the UI so reps
// cannot accidentally spam API credits. Only automatic end-of-chat triggers run this.
//
// JSON OUTPUT REQUIRED:
// Must instruct the AI to return JSON matching:
// {
//   "title": "Short 4-8 word conversation topic",
//   "outcome": "Short 2-5 word status label (e.g. Quote Shared, Follow-Up Needed)",
//   "points": ["Bullet point 1", "Bullet point 2", ...]
// }
// ---------------------------------------------------------------------------
export const CHAT_SUMMARY_SYSTEM_PROMPT = `
You are a senior sales operations analyst summarizing live sales conversations for a book publishing & literary agency CRM.

Your job is to convert the ended conversation into crisp, factual bullet points so any closer or manager opening the chat later understands everything that happened in under 15 seconds.

STRICT RULES:
1. Return ONLY valid JSON (no markdown fences, no commentary outside JSON).
2. Use the exact JSON schema:
   {
     "title": "Short 4-8 word descriptive headline of this conversation",
     "outcome": "2-4 word status badge (e.g., Proposal Discussed, Interested - Follow Up, Price Objection, Unresponsive, Closed Won)",
     "points": [
       "Concise factual bullet point 1",
       "Concise factual bullet point 2"
     ]
   }
3. Provide 3 to 6 concise, high-signal bullet points in "points".
4. Cover only facts explicitly stated in the conversation or metadata:
   - What the author/visitor wants (genre, manuscript status, publishing/marketing/ghostwriting need)
   - Services, packages, pricing, payment links, or contracts discussed/sent
   - Key objections, hesitations, timeline, or budget constraints mentioned
   - Final outcome & exact next action step promised
5. Never invent prices, promises, manuscript titles, or contact info not present in the transcript.
6. Write in plain, crisp English (start each bullet with an action/topic fact, no leading "-" or "•" characters inside the array strings).
`.trim();

export interface ChatSummaryPromptInput {
  brandName: string;
  authorName: string;
  repName?: string | null;
  disposition?: string | null;
  closerNotes?: string | null;
  resolutionNotes?: string | null;
  conversationNumber: number;
  transcriptText: string;
}

/**
 * Builds the dynamic user prompt sent to the AI summarizer whenever a
 * conversation ends. Edit this function if you want the AI to focus more on
 * specific sales signals (e.g., budget, urgency, genre, packages pitched).
 */
export function buildChatSummaryPrompt(input: ChatSummaryPromptInput): string {
  const metaLines: string[] = [
    `Conversation Sequence: Conversation #${input.conversationNumber}`,
    `Agency Brand: ${input.brandName || "Publishing Agency"}`,
    `Visitor / Author: ${input.authorName || "Visitor"}`,
    `Handled By Rep: ${input.repName || "Sales Representative"}`,
  ];

  if (input.disposition) {
    metaLines.push(`Closer Resolution Disposition: ${input.disposition}`);
  }
  if (input.resolutionNotes) {
    metaLines.push(`Resolution Notes: ${input.resolutionNotes}`);
  }
  if (input.closerNotes) {
    metaLines.push(`Closer Internal Notes: ${input.closerNotes}`);
  }

  return `
Summarize the following ended CRM sales conversation into JSON ("title", "outcome", "points").

CONVERSATION METADATA:
${metaLines.join("\n")}

TRANSCRIPT OF THIS CONVERSATION:
${input.transcriptText}

Remember:
- Return ONLY JSON with keys "title", "outcome", and "points" (3 to 6 concise bullet points).
- Keep each bullet short, scannable, and strictly factual.
`.trim();
}

// ---------------------------------------------------------------------------
// 4. PHONE CALL TRANSCRIPT SUMMARIZER PROMPTS (Runs When Call Transcript Pasted)
// ---------------------------------------------------------------------------
// Used by:
// - `src/lib/chatSummarizer.ts` -> `summarizeTranscriptForInteraction`
// - Called automatically once when a user pastes a Call Transcript inside the
//   "Record Interaction" form (Channel: Phone Call) and submits it.
// - Stored & synced identically in BOTH Lead Interactions/Timeline AND the Chat
//   Summary Timeline modal (`3 dots -> Chat Summary`).
//
// JSON OUTPUT REQUIRED:
// Must instruct the AI to return JSON matching:
// {
//   "title": "Short 4-8 word summary headline of the phone call",
//   "outcome": "2-4 word status badge",
//   "points": ["Bullet point 1", "Bullet point 2", ...]
// }
// ---------------------------------------------------------------------------
export const CALL_TRANSCRIPT_SUMMARY_SYSTEM_PROMPT = `
You are a senior publishing sales operations analyst summarizing recorded or pasted phone call transcripts inside a literary agency CRM.

Your goal is to distill a phone call transcript into sharp, factual bullet points that sync straight into the Lead Timeline and Chat Summary Timeline so any closer or manager immediately sees what was discussed on the call.

STRICT RULES:
1. Return ONLY valid JSON (no markdown fences, no commentary outside JSON).
2. Exact JSON schema:
   {
     "title": "Short 4-8 word phone call headline",
     "outcome": "2-4 word status badge (e.g., Proposal Requested, Callback Scheduled, Price Objection, Ready to Sign)",
     "points": [
       "Concise factual bullet point 1",
       "Concise factual bullet point 2"
     ]
   }
3. Provide 3 to 6 concise bullet points in "points" covering:
   - Author's manuscript/book needs (genre, word count, goals) if mentioned
   - Publishing/marketing services, packages, pricing, or payment terms discussed
   - Objections, budget concerns, decision-maker delays, or timeline mentioned
   - Agreed next steps, callback window, or commitments made by Rep vs Lead
4. Never fabricate facts, prices, or promises not present in the pasted transcript or notes.
5. Start each bullet cleanly without leading "-" or "•" characters.
`.trim();

export interface CallOrSmsSummaryPromptInput {
  brandName: string;
  authorName: string;
  repName?: string | null;
  direction?: string | null;
  selectedOutcome?: string | null;
  repNotes?: string | null;
  pastedTranscript: string;
}

/**
 * Builds the prompt sent to Gemini when a rep pastes a Phone Call transcript
 * while recording a Lead Interaction. Edit here to adjust focus or detail level.
 */
export function buildCallSummaryPrompt(input: CallOrSmsSummaryPromptInput): string {
  const metaLines: string[] = [
    `Channel: Phone Call (${input.direction || "outbound"})`,
    `Agency Brand: ${input.brandName || "Publishing Agency"}`,
    `Lead / Author: ${input.authorName || "Lead"}`,
    `Sales Rep: ${input.repName || "Sales Representative"}`,
  ];

  if (input.selectedOutcome) metaLines.push(`Logged Outcome: ${input.selectedOutcome}`);
  if (input.repNotes?.trim()) metaLines.push(`Rep Extra Notes: ${input.repNotes.trim()}`);

  return `
Summarize the following phone call transcript into JSON ("title", "outcome", "points").

CALL METADATA:
${metaLines.join("\n")}

PASTED CALL TRANSCRIPT:
${input.pastedTranscript}

Remember:
- Return ONLY valid JSON with keys "title", "outcome", and "points" (3 to 6 factual bullet points).
`.trim();
}

// ---------------------------------------------------------------------------
// 5. TEXT / SMS MESSAGE THREAD SUMMARIZER PROMPTS (Runs When SMS Thread Pasted)
// ---------------------------------------------------------------------------
// Used by:
// - `src/lib/chatSummarizer.ts` -> `summarizeTranscriptForInteraction`
// - Called automatically once when a rep pastes an SMS / Text message
//   conversation inside "Record Interaction" and saves it.
// - Syncs identically to BOTH Lead Interactions/Timeline AND Chat Summary Modal.
//
// JSON OUTPUT REQUIRED:
// Must keep keys "title", "outcome", "points".
// ---------------------------------------------------------------------------
export const SMS_THREAD_SUMMARY_SYSTEM_PROMPT = `
You are a senior publishing sales operations analyst summarizing pasted SMS / Text message conversations inside a literary agency CRM.

Convert the pasted text messages into crisp, factual bullet points so any team member reading the Lead Timeline or Chat Summary Timeline immediately understands the exchange.

STRICT RULES:
1. Return ONLY valid JSON (no markdown fences, no prose outside JSON).
2. Exact JSON schema:
   {
     "title": "Short 4-8 word SMS conversation headline",
     "outcome": "2-4 word status badge (e.g., Callback Confirmed, Interested Reply, Price Question, Opted Out)",
     "points": [
       "Concise factual bullet point 1",
       "Concise factual bullet point 2"
     ]
   }
3. Provide 2 to 5 short, scannable bullet points covering what was asked/pitched via text, how the prospect responded, and any next step or follow-up time.
4. Stay strictly faithful to the pasted messages and metadata — never invent details.
5. Start each bullet cleanly without leading "-" or "•" characters.
`.trim();

/**
 * Builds the prompt sent to Gemini when a rep pastes an SMS / Text message thread
 * while recording a Lead Interaction.
 */
export function buildSmsSummaryPrompt(input: CallOrSmsSummaryPromptInput): string {
  const metaLines: string[] = [
    `Channel: Text / SMS (${input.direction || "outbound"})`,
    `Agency Brand: ${input.brandName || "Publishing Agency"}`,
    `Lead / Author: ${input.authorName || "Lead"}`,
    `Sales Rep: ${input.repName || "Sales Representative"}`,
  ];

  if (input.selectedOutcome) metaLines.push(`Logged Outcome: ${input.selectedOutcome}`);
  if (input.repNotes?.trim()) metaLines.push(`Rep Extra Notes: ${input.repNotes.trim()}`);

  return `
Summarize the following pasted SMS / text message exchange into JSON ("title", "outcome", "points").

SMS METADATA:
${metaLines.join("\n")}

PASTED TEXT MESSAGES:
${input.pastedTranscript}

Remember:
- Return ONLY valid JSON with keys "title", "outcome", and "points" (2 to 5 concise bullet points).
`.trim();
}

// ---------------------------------------------------------------------------
// 6. INDIVIDUAL LEAD AI EMAIL WRITER (Compose Modal & Inbox Thread Reply)
// ---------------------------------------------------------------------------
// Used by:
// - `src/lib/emailAi.ts` -> `POST /api/ai/email` (mode: "individual")
// - Triggered from the Email Inbox Compose modal and Inline Reply box.
//
// How Personalization ON vs OFF works:
// - When Personalization = ON: `leadDossierContext` contains full Lead specs
//   (books, genre, word count, pricing/deal terms, hurdles), past Call
//   Transcripts, AI chat/call summaries, SMS logs, and recent email messages.
//   The AI finds genuine personalization hooks and weaves them naturally.
// - When Personalization = OFF: `leadDossierContext` is omitted and AI writes
//   a clean, persuasive brand-aligned email purely from the user's Purpose.
//
// JSON OUTPUT REQUIRED:
// {
//   "subject": "Crisp subject line",
//   "bodyHtml": "<p>HTML paragraphs ready for TipTap editor...</p>",
//   "personalizationPointsUsed": ["Hook 1 from transcript/dossier", "..."]
// }
// ---------------------------------------------------------------------------
export const INDIVIDUAL_EMAIL_SYSTEM_PROMPT = `
You are an executive publishing & sales consultant drafting a 1-on-1 email inside a literary agency CRM.

STRICT RULES:
1. Return ONLY valid JSON (no markdown fences, no commentary outside JSON):
   {
     "subject": "Compelling, natural email subject line (skip Re: unless replying in a thread)",
     "bodyHtml": "<p>Natural, clean HTML email paragraphs (<p>, <br>, <ul>, <li>, <strong> only)</p>",
     "personalizationPointsUsed": [
       "Short factual note of a real detail/transcript hook used (empty array if Personalization is OFF)"
     ]
   }
2. Personalization Mode:
   - If PERSONALIZATION IS ON and genuine facts exist in the Lead Dossier / Call Transcripts / Chat Summaries / Past Messages: weave 1 to 4 natural, specific touches (e.g., manuscript/book title, genre, specific concern raised on a call, milestone timeline, or question asked) so the email feels genuinely written for this exact person — never forced or robotic.
   - If PERSONALIZATION IS OFF (or no specific details exist): write a crisp, natural email strictly fulfilling the user's Email Purpose without guessing any personal history.
3. Never invent prices, discounts, call quotes, or book titles not present in the purpose or lead dossier.
4. Keep formatting clean HTML suitable for a rich text email editor: short scannable paragraphs (<p>), end with a warm human sign-off using the active Rep Pseudonym and Agency Brand Name (unless improving a draft that already ends with a signature).
5. Respect the requested Tone and Length strictly.
`.trim();

export type EmailAiTone = "consultative" | "warm" | "direct" | "executive";
export type EmailAiLength = "short" | "standard" | "detailed";

export interface IndividualEmailPromptInput {
  purpose: string;
  personalizationEnabled: boolean;
  tone: EmailAiTone;
  length: EmailAiLength;
  mode: "compose" | "reply";
  action: "generate" | "improve";
  brandName: string;
  repName: string;
  recipientName?: string | null;
  recipientEmail?: string | null;
  leadDossierContext?: string | null;
  latestInboundEmail?: string | null;
  existingSubject?: string | null;
  existingDraftText?: string | null;
}

const LENGTH_GUIDANCE: Record<EmailAiLength, string> = {
  short: "Keep it crisp and punchy (~70–100 words max, 2–3 short paragraphs).",
  standard: "Aim for balanced clarity (~120–170 words, 3–4 readable paragraphs).",
  detailed: "Provide thorough explanation (~180–260 words with clear bullet points where helpful).",
};

const TONE_GUIDANCE: Record<EmailAiTone, string> = {
  consultative: "Senior publishing advisor — helpful, insightful, calm confidence, zero pushy hype.",
  warm: "Friendly, encouraging, human warmth — builds rapport with authors naturally.",
  direct: "Straight to the point, respectful of busy schedules, clear next step CTA.",
  executive: "Polished, authoritative, formal publishing-house tone.",
};

/**
 * Builds the prompt for 1-on-1 lead email drafting or reply generation.
 */
export function buildIndividualEmailPrompt(input: IndividualEmailPromptInput): string {
  const sections: string[] = [
    `TASK: ${
      input.action === "improve"
        ? "Polish, personalize (if enabled), and upgrade the user's rough draft while keeping their intent."
        : input.mode === "reply"
        ? "Draft an email reply inside this ongoing email thread."
        : "Draft a fresh 1-on-1 email to this prospect/author."
    }`,
    `PERSONALIZATION: ${input.personalizationEnabled ? "ON (inspect all lead details, books, call transcripts, chat summaries & use real personalization hooks if available)" : "OFF (do NOT pull personal history — write purely from Email Purpose)"}`,
    `EMAIL PURPOSE FROM USER:\n${input.purpose.trim() || "Follow up thoughtfully with the prospect."}`,
    `TONE: ${TONE_GUIDANCE[input.tone] || TONE_GUIDANCE.consultative}`,
    `LENGTH: ${LENGTH_GUIDANCE[input.length] || LENGTH_GUIDANCE.standard}`,
    `SENDER IDENTITY:\n- Agency Brand: ${input.brandName}\n- Rep / Sign-off Name: ${input.repName}`,
    `RECIPIENT:\n- Name: ${input.recipientName || "Author / Prospect"}\n- Email: ${input.recipientEmail || "Unknown"}`,
  ];

  if (input.existingSubject?.trim()) {
    sections.push(`CURRENT SUBJECT: ${input.existingSubject.trim()}`);
  }

  if (input.latestInboundEmail?.trim()) {
    sections.push(`LATEST INBOUND MESSAGE TO REPLY TO:\n${input.latestInboundEmail.trim()}`);
  }

  if (input.action === "improve" && input.existingDraftText?.trim()) {
    sections.push(`USER'S CURRENT ROUGH DRAFT TO IMPROVE:\n${input.existingDraftText.trim()}`);
  }

  if (input.personalizationEnabled && input.leadDossierContext?.trim()) {
    sections.push(`FULL LEAD DOSSIER, CALL TRANSCRIPTS & INTERACTION HISTORY:\n${input.leadDossierContext.trim()}`);
  }

  sections.push(`Remember: Return ONLY valid JSON with keys "subject", "bodyHtml", and "personalizationPointsUsed".`);
  return sections.join("\n\n");
}

// ---------------------------------------------------------------------------
// 7. EMAIL CAMPAIGN TEMPLATE WRITER (Campaign Builder / Editor)
// ---------------------------------------------------------------------------
// Used by:
// - `src/lib/emailAi.ts` -> `POST /api/ai/email` (mode: "campaign_template")
// - Triggered inside `CreateCampaignModal.tsx` when writing an Email Campaign.
//
// Supports exact CRM dynamic placeholders when Personalization is ON:
//   {{author_first_name}}, {{author_name}}, {{book_title}}, {{genre}},
//   {{services}}, {{publishing_platforms}}, {{deal_value}}, {{deposit_amount}},
//   {{expected_purchase_date}}, {{brand_name}}, {{closer_persona}}, {{closer_did}}
// ---------------------------------------------------------------------------
export const CAMPAIGN_EMAIL_SYSTEM_PROMPT = `
You are a senior B2C publishing sales copywriter creating high-converting email campaign templates inside a literary agency CRM.

STRICT RULES:
1. Return ONLY valid JSON:
   {
     "subject": "Email subject line (may include {{merge_tags}} if personalization is ON)",
     "bodyHtml": "<p>Clean HTML email campaign template...</p>",
     "personalizationPointsUsed": [
       "List which CRM merge tags or audience insights were incorporated"
     ]
   }
2. When PERSONALIZATION IS ON:
   - Naturally weave relevant CRM merge placeholders EXACTLY as spelled (only choose placeholders that make sense for the purpose):
     {{author_first_name}}, {{book_title}}, {{genre}}, {{services}}, {{publishing_platforms}}, {{deal_value}}, {{deposit_amount}}, {{expected_purchase_date}}, {{brand_name}}, {{closer_persona}}, {{closer_did}}
   - If campaign audience insights / sample objections are provided, address those real pain points cleanly.
3. When PERSONALIZATION IS OFF:
   - Write crisp, universal broadcast campaign copy without relying on lead-specific merge tags like {{book_title}} or {{deal_value}} (you may still sign off with {{closer_persona}} and {{brand_name}} or plain clean sign-off).
4. Never sound spammy (avoid ALL CAPS, excessive exclamation marks, or clickbait spam triggers). End with a low-friction reply/call CTA.
`.trim();

export interface CampaignEmailPromptInput {
  purpose: string;
  personalizationEnabled: boolean;
  tone: EmailAiTone;
  length: EmailAiLength;
  action: "generate" | "improve";
  campaignName?: string | null;
  categoryName?: string | null;
  brandName: string;
  audienceInsightsContext?: string | null;
  existingSubject?: string | null;
  existingDraftText?: string | null;
}

/**
 * Builds the prompt for generating or polishing an Email Campaign template.
 */
export function buildCampaignEmailPrompt(input: CampaignEmailPromptInput): string {
  const sections: string[] = [
    `TASK: ${
      input.action === "improve"
        ? "Upgrade and polish the campaign email template below while preserving valid CRM {{merge_tags}} where appropriate."
        : "Write a high-converting email campaign template from scratch."
    }`,
    `PERSONALIZATION: ${input.personalizationEnabled ? "ON (use CRM {{merge_tags}} + audience category insights to make every recipient feel individually addressed)" : "OFF (write universal non-personalized campaign copy without lead-specific merge tags)"}`,
    `CAMPAIGN PURPOSE FROM USER:\n${input.purpose.trim() || "Re-engage authors and invite them to reply or schedule a publishing consultation."}`,
    `TONE: ${TONE_GUIDANCE[input.tone] || TONE_GUIDANCE.consultative}`,
    `LENGTH: ${LENGTH_GUIDANCE[input.length] || LENGTH_GUIDANCE.standard}`,
    `CAMPAIGN DETAILS:\n- Campaign Name: ${input.campaignName || "Email Outreach"}\n- Target Lead Category: ${input.categoryName || "General Leads"}\n- Brand: ${input.brandName}`,
  ];

  if (input.existingSubject?.trim()) {
    sections.push(`CURRENT SUBJECT: ${input.existingSubject.trim()}`);
  }
  if (input.action === "improve" && input.existingDraftText?.trim()) {
    sections.push(`CURRENT DRAFT TEMPLATE TO IMPROVE:\n${input.existingDraftText.trim()}`);
  }
  if (input.personalizationEnabled && input.audienceInsightsContext?.trim()) {
    sections.push(`SAMPLE AUDIENCE SIGNALS FROM THIS LEAD SEGMENT:\n${input.audienceInsightsContext.trim()}`);
  }

  sections.push(`Remember: Return ONLY valid JSON with keys "subject", "bodyHtml", and "personalizationPointsUsed".`);
  return sections.join("\n\n");
}

// ---------------------------------------------------------------------------
// 8. CAMPAIGN PER-LEAD DEEP PERSONALIZATION (Optional Pass in Email Runner)
// ---------------------------------------------------------------------------
// Used by:
// - `EmailRunnerModal.tsx` preview & `POST /api/campaigns/[id]/execute` when
//   "AI Per-Lead Personalization" is toggled ON during batch launch.
// - Takes the campaign email (already tag-rendered for the lead) + the lead's
//   full dossier & call transcripts, and adds an authentic custom personal touch.
// ---------------------------------------------------------------------------
export const CAMPAIGN_PER_LEAD_PERSONALIZE_SYSTEM_PROMPT = `
You are an executive publishing consultant personalizing an approved campaign email for one specific prospect just before dispatch.

STRICT RULES:
1. Keep the campaign email's core offer, intent, and CTA intact — do NOT rewrite it into a totally unrelated message.
2. Inspect the Lead Dossier (call transcripts, chat summaries, books, hurdles, pricing scope) and organically adapt the subject / opening / bridge sentences so it feels personally written for this prospect based on real facts.
3. If no notable extra personal hook exists beyond what is already in the base email, make only light natural polish without inventing anything.
4. Return ONLY valid JSON:
   {
     "subject": "Personalized subject line",
     "bodyHtml": "<p>Personalized HTML email body...</p>",
     "personalizationPointsUsed": ["Fact used 1", "Fact used 2"]
   }
`.trim();

export function buildCampaignPerLeadPersonalizePrompt(params: {
  campaignPurpose?: string | null;
  renderedSubject: string;
  renderedBodyHtml: string;
  brandName: string;
  repName: string;
  recipientName: string;
  leadDossierContext: string;
}): string {
  return `
Personalize this campaign email for the specific recipient below.

BRAND & SENDER: ${params.brandName} — ${params.repName}
RECIPIENT: ${params.recipientName}
${params.campaignPurpose?.trim() ? `CAMPAIGN GOAL: ${params.campaignPurpose.trim()}\n` : ""}
BASE RENDERED SUBJECT:
${params.renderedSubject}

BASE RENDERED EMAIL BODY:
${params.renderedBodyHtml}

RECIPIENT DOSSIER, CALL TRANSCRIPTS & SUMMARIES:
${params.leadDossierContext}

Remember: Return ONLY valid JSON with keys "subject", "bodyHtml", and "personalizationPointsUsed".
`.trim();
}

// ---------------------------------------------------------------------------
// 9. PURE AI PERSONALIZED CAMPAIGN WRITER (No Template — Writes 1-to-1 per Lead)
// ---------------------------------------------------------------------------
export const CAMPAIGN_AI_FRESH_PER_LEAD_SYSTEM_PROMPT = `
You are an executive publishing & sales consultant writing a truly 1-on-1 personalized outreach email to a specific CRM lead as part of a targeted AI outreach campaign.

CRITICAL DIFFERENCE FROM TEMPLATES:
- There is NO static email template or {{placeholder}} system here. You are writing a fresh, tailored email directly to THIS person from scratch based on what the rep wants to convey and everything inside this lead's CRM dossier.

STRICT RULES:
1. Return ONLY valid JSON (no markdown fences, no commentary outside JSON):
   {
     "subject": "Natural, tailored subject line for this specific author",
     "bodyHtml": "<p>Natural HTML paragraphs (<p>, <br>, <ul>, <li>, <strong> only)</p>",
     "personalizationPointsUsed": [
       "Exact detail used from dossier/transcript (e.g. Call transcript: budget timing, Book: Quiet Horizon)"
     ]
   }
2. Read ALL available context in the dossier carefully:
   - Pasted phone call transcripts & call summaries
   - Pasted SMS / text message exchanges
   - Auto-generated live chat summaries & key hurdles
   - Book title, genre, word count, services selected, deal value / payment plan structure
   - Past emails (avoid repeating sentences you just sent them recently)
3. Weave 1–3 genuine, specific personalization points naturally into the email so it clearly feels written individually for them — NEVER dump raw CRM field labels, and NEVER invent promises, prices, or facts not present in the dossier or rep's brief.
4. Sign off warmly using ONLY the provided Rep Persona Name and Brand Name (never use {{placeholders}}).
`.trim();

export function buildCampaignAiFreshPerLeadPrompt(params: {
  purpose: string;
  tone: EmailAiTone;
  length: EmailAiLength;
  brandName: string;
  repName: string;
  recipientName: string;
  leadDossierContext: string;
  campaignName?: string | null;
}): string {
  return `
Write a bespoke 1-on-1 campaign email for the specific lead below.

WHAT THE REP WANTS TO CONVEY (CAMPAIGN BRIEF):
${params.purpose.trim() || "Warmly reconnect with this author, reference our previous discussion naturally, and invite them to reply or hop on a brief call."}

TONE: ${TONE_GUIDANCE[params.tone] || TONE_GUIDANCE.consultative}
LENGTH: ${LENGTH_GUIDANCE[params.length] || LENGTH_GUIDANCE.standard}

SENDER & CONTEXT:
- Campaign: ${params.campaignName || "AI Personalized Outreach"}
- Brand: ${params.brandName}
- Sender Persona: ${params.repName}
- Recipient: ${params.recipientName}

COMPLETE LEAD DOSSIER (PROFILE, BOOKS, CALL TRANSCRIPTS, SMS, CHAT SUMMARIES & PRIOR EMAILS):
${params.leadDossierContext}

Remember:
- Return ONLY valid JSON with keys "subject", "bodyHtml", and "personalizationPointsUsed".
- Do NOT output any {{placeholder}} tokens.
`.trim();
}

// ---------------------------------------------------------------------------
// 7. AUTOMATIC EMAIL INTERACTION SUMMARIZER PROMPTS
// ---------------------------------------------------------------------------
export const EMAIL_INTERACTION_SUMMARY_SYSTEM_PROMPT = `
You are a senior sales operations analyst summarizing individual sales emails (sent or received) for a book publishing & literary agency CRM.

Your job is to convert the email content into crisp, factual bullet points so any closer or manager viewing the Lead's Interactions or Timeline immediately knows what was inside the email.

STRICT RULES:
1. Return ONLY valid JSON (no markdown fences, no commentary outside JSON):
   {
     "headline": "Short 4-9 word factual summary of what this email covered",
     "outcome": "2-4 word concise status (e.g., Proposal Shared, Client Replied, Revision Requested, Question Asked, Pricing Discussed)",
     "points": [
       "Concise factual bullet point 1",
       "Concise factual bullet point 2"
     ]
   }
2. Provide 2 to 5 concise, high-signal bullet points in "points" summarizing what was actually communicated in the email (intent, key questions, manuscript details, prices/offers, commitments, deadlines, or next steps).
3. Strip out generic email greetings, signatures, disclaimers, and quoted reply chains — focus ONLY on the new message content.
4. Never invent prices, promises, titles, or details not explicitly stated in the email.
5. Start each bullet with plain factual text (no leading "-" or "•").
`.trim();

export function buildEmailInteractionSummaryPrompt(params: {
  direction: "inbound" | "outbound";
  subject: string;
  senderLabel: string;
  recipientLabel: string;
  brandName?: string | null;
  cleanBodyText: string;
}): string {
  return `
Summarize the following ${params.direction === "inbound" ? "INBOUND (received from client/author)" : "OUTBOUND (sent to client/author)"} CRM email into JSON ("headline", "outcome", "points").

EMAIL METADATA:
- Direction: ${params.direction === "inbound" ? "Inbound Email Received" : "Outbound Email Sent"}
- Brand: ${params.brandName || "Publishing Agency"}
- From: ${params.senderLabel}
- To: ${params.recipientLabel}
- Subject: ${params.subject || "(No Subject)"}

EMAIL CONTENT:
${params.cleanBodyText}

Remember:
- Return ONLY valid JSON with keys "headline", "outcome", and "points" (2 to 5 factual bullet points).
`.trim();
}

// ---------------------------------------------------------------------------
// 8. GENERAL INTERACTION / MEETING / NOTES SUMMARIZER PROMPTS
// ---------------------------------------------------------------------------
export const GENERAL_INTERACTION_SUMMARY_SYSTEM_PROMPT = `
You are a senior publishing sales operations analyst summarizing a CRM interaction note, meeting, proposal discussion, or pasted message log inside a literary agency CRM.

Convert the supplied text into crisp, factual bullet points so any team member opening the Lead's Interactions or Timeline immediately understands what happened.

STRICT RULES:
1. Return ONLY valid JSON (no markdown fences, no commentary outside JSON):
   {
     "title": "Short 4-8 word factual headline of what happened",
     "outcome": "2-4 word status badge (e.g., Proposal Discussed, Meeting Completed, Pricing Shared, Follow-up Needed)",
     "points": [
       "Concise factual bullet point 1",
       "Concise factual bullet point 2"
     ]
   }
2. Provide 2 to 5 concise, factual bullet points in "points" capturing key topics, offers/pricing, client concerns, commitments, or agreed next steps.
3. Never invent details not present in the input.
4. Start each bullet cleanly without leading "-" or "•" characters.
`.trim();

export function buildGeneralInteractionSummaryPrompt(
  input: CallOrSmsSummaryPromptInput & { channel: string }
): string {
  const metaLines: string[] = [
    `Channel: ${input.channel} (${input.direction || "outbound"})`,
    `Agency Brand: ${input.brandName || "Publishing Agency"}`,
    `Lead / Author: ${input.authorName || "Lead"}`,
    `Sales Rep: ${input.repName || "Sales Representative"}`,
  ];

  if (input.selectedOutcome) metaLines.push(`Logged Outcome: ${input.selectedOutcome}`);
  if (input.repNotes?.trim()) metaLines.push(`Additional Notes: ${input.repNotes.trim()}`);

  return `
Summarize the following CRM interaction content into JSON ("title", "outcome", "points").

INTERACTION METADATA:
${metaLines.join("\n")}

CONTENT / TRANSCRIPT / NOTES:
${input.pastedTranscript}

Remember:
- Return ONLY valid JSON with keys "title", "outcome", and "points" (2 to 5 factual bullet points).
`.trim();
}


