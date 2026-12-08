"use client";

import React from "react";
import { Portal } from "@/components/common/Portal";
import { NegotiationLead, InteractionType } from "@/types/radar";
import { Activity, X } from "lucide-react";
import {
  UniversalInteractionForm,
  UniversalChannel,
  UniversalInteractionSubmitData,
} from "@/components/common/UniversalInteractionForm";
import { extractApiErrorMessage, safeParseResponseJson } from "@/lib/clientError";

interface LogInteractionModalProps {
  isOpen: boolean;
  onClose: () => void;
  lead: NegotiationLead | null;
  currentPersonaName: string;
  approachingBrandId?: string | null;
  approachingBrandName?: string | null;
  presetChannel?: UniversalChannel;
  presetDirection?: "inbound" | "outbound" | "internal";
  presetType?: InteractionType;
  lockChannel?: boolean;
  campaignId?: string;
  campaignName?: string;
  executionLogId?: string;
  showMoveToFollowups?: boolean;
  titleOverride?: string;
  onSaved: () => Promise<void> | void;
}

export function LogInteractionModal({
  isOpen,
  onClose,
  lead,
  currentPersonaName,
  approachingBrandId,
  approachingBrandName,
  presetChannel = "Phone Call",
  presetDirection = "outbound",
  presetType,
  lockChannel = false,
  campaignId,
  campaignName,
  executionLogId,
  showMoveToFollowups = false,
  titleOverride,
  onSaved,
}: LogInteractionModalProps) {
  if (!isOpen || !lead) return null;

  const handleSubmit = async (data: UniversalInteractionSubmitData) => {
    if (campaignId && executionLogId) {
      const res = await fetch(`/api/campaigns/${campaignId}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "log_manual_outcome",
          manualLogId: executionLogId,
          manualOutcome: data.outcome,
          manualNotes: data.details,
          manualSentiment: data.sentiment,
          manualObjection: data.objectionCategory,
          manualPromoteToFollowups: data.promoteToFollowups,
          rawTranscript: data.rawTranscript,
          approachingBrandId: data.selectedBrandId,
          approachingBrandName: data.selectedBrandName,
        }),
      });
      const json = await safeParseResponseJson(res);
      if (!res.ok || !json?.success) {
        throw new Error(await extractApiErrorMessage(res, "Failed to log outcome.", json));
      }
      await onSaved();
      onClose();
      return;
    }

    const res = await fetch(`/api/leads/${lead.id}/interactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: data.type,
        direction: data.direction,
        channel: data.channel,
        summary: data.summary,
        details: [
          data.details || null,
          data.durationSec ? `Duration: ${data.durationSec}s` : null,
        ]
          .filter(Boolean)
          .join(" • ") || null,
        rawTranscript: data.rawTranscript,
        outcome: data.outcome,
        sentiment: data.sentiment,
        objectionCategory: data.objectionCategory,
        campaignSegment: data.campaignSegment,
        campaignName: campaignName || null,
        brandId: data.selectedBrandId || lead.brandId || null,
        brandName: data.selectedBrandName || lead.brandName,
        promoteToFollowups: data.promoteToFollowups,
        callbackAt: data.callbackAt,
        callbackTimeOptional: data.callbackTimeOptional,
        occurredAt: data.occurredAt || new Date().toISOString(),
      }),
    });
    const json = await safeParseResponseJson(res);
    if (!res.ok || !json?.success) {
      throw new Error(await extractApiErrorMessage(res, "Failed to record interaction.", json));
    }
    await onSaved();
    onClose();
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-xl w-full flex flex-col text-left animate-in zoom-in-95 max-h-[92vh] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between shrink-0 bg-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                <Activity className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  {titleOverride || `Record Interaction — ${lead.authorName}`}
                </h3>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 overflow-y-auto chat-scrollbar">
            <UniversalInteractionForm
              lead={lead}
              repDisplayLabel={currentPersonaName}
              approachingBrandId={approachingBrandId}
              approachingBrandName={approachingBrandName}
              presetChannel={presetChannel}
              presetDirection={presetDirection}
              presetType={presetType}
              lockChannel={lockChannel}
              campaignName={campaignName}
              showMoveToFollowups={
                showMoveToFollowups ||
                lead.pipelineStage === "Campaigns" ||
                lead.pipelineStage === "Cold Lead Pool"
              }
              showTimestampEdit={!executionLogId}
              showCallDuration={!lockChannel || presetChannel === "Phone Call"}
              submitLabel={executionLogId ? "Save Outcome" : "Record Interaction"}
              onSubmit={handleSubmit}
              onCancel={onClose}
            />
          </div>
        </div>
      </div>
    </Portal>
  );
}
