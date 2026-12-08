"use client";

import { useState, useEffect, useCallback } from "react";
import {
  DEFAULT_GENRES,
  DEFAULT_PUBLISHING_FORMATS,
  DEFAULT_PUBLISHING_PLATFORMS,
  DEFAULT_BOOK_STAGE_CATEGORIES,
  DEFAULT_PUBLISHING_SERVICES,
  DEFAULT_BOOK_COVER_STATUSES,
  DEFAULT_PURCHASE_INTENT_OPTIONS,
  DEFAULT_PIPELINE_STAGES,
  BookCoverOptionItem,
  BookStageCategoryItem,
  PurchaseIntentOptionItem,
  PipelineStageConfigItem,
  parseGenres,
  parsePublishingFormats,
  parsePublishingPlatforms,
  parseBookStageCategories,
  parsePublishingServices,
  parseBookCoverStatuses,
  parsePurchaseIntentOptions,
  parsePipelineStages,
} from "@/lib/taxonomies";

export interface TaxonomiesSnapshot {
  customGenres?: string | null;
  customPublishingFormats?: string | null;
  customPublishingPlatforms?: string | null;
  customBookStageCategories?: string | null;
  customPublishingServices?: string | null;
  customBookCoverStatuses?: string | null;
  customPurchaseIntentOptions?: string | null;
  customPipelineStages?: string | null;
}

const STORAGE_KEY = "omni_crm_custom_taxonomies";
const WINDOW_EVENT = "omni:taxonomies-updated";
const BROADCAST_CHANNEL = "omni_taxonomies";

export function broadcastTaxonomiesUpdated(snapshot: TaxonomiesSnapshot) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent(WINDOW_EVENT, { detail: snapshot }));
  } catch {}
  try {
    if ("BroadcastChannel" in window) {
      const ch = new BroadcastChannel(BROADCAST_CHANNEL);
      ch.postMessage(snapshot);
      ch.close();
    }
  } catch {}
}

export function useTaxonomies() {
  const [genresList, setGenresList] = useState<string[]>(DEFAULT_GENRES);
  const [publishingFormatsList, setPublishingFormatsList] = useState<string[]>(DEFAULT_PUBLISHING_FORMATS);
  const [publishingPlatformsList, setPublishingPlatformsList] = useState<string[]>(DEFAULT_PUBLISHING_PLATFORMS);
  const [bookStageCategoriesList, setBookStageCategoriesList] = useState<BookStageCategoryItem[]>(DEFAULT_BOOK_STAGE_CATEGORIES);
  const [servicesList, setServicesList] = useState<string[]>(DEFAULT_PUBLISHING_SERVICES);
  const [coverOptionsList, setCoverOptionsList] = useState<BookCoverOptionItem[]>(DEFAULT_BOOK_COVER_STATUSES);
  const [purchaseIntentOptionsList, setPurchaseIntentOptionsList] = useState<PurchaseIntentOptionItem[]>(DEFAULT_PURCHASE_INTENT_OPTIONS);
  const [pipelineStagesList, setPipelineStagesList] = useState<PipelineStageConfigItem[]>(DEFAULT_PIPELINE_STAGES);

  const applySnapshot = useCallback((snapshot?: TaxonomiesSnapshot | null) => {
    if (!snapshot) return;
    if (snapshot.customGenres !== undefined && snapshot.customGenres !== null) {
      setGenresList(parseGenres(snapshot.customGenres));
    }
    if (snapshot.customPublishingFormats !== undefined && snapshot.customPublishingFormats !== null) {
      setPublishingFormatsList(parsePublishingFormats(snapshot.customPublishingFormats));
    }
    if (snapshot.customPublishingPlatforms !== undefined && snapshot.customPublishingPlatforms !== null) {
      setPublishingPlatformsList(parsePublishingPlatforms(snapshot.customPublishingPlatforms));
    }
    if (snapshot.customBookStageCategories !== undefined && snapshot.customBookStageCategories !== null) {
      setBookStageCategoriesList(parseBookStageCategories(snapshot.customBookStageCategories));
    }
    if (snapshot.customPublishingServices !== undefined && snapshot.customPublishingServices !== null) {
      setServicesList(parsePublishingServices(snapshot.customPublishingServices));
    }
    if (snapshot.customBookCoverStatuses !== undefined && snapshot.customBookCoverStatuses !== null) {
      setCoverOptionsList(parseBookCoverStatuses(snapshot.customBookCoverStatuses));
    }
    if (snapshot.customPurchaseIntentOptions !== undefined && snapshot.customPurchaseIntentOptions !== null) {
      setPurchaseIntentOptionsList(parsePurchaseIntentOptions(snapshot.customPurchaseIntentOptions));
    }
    if (snapshot.customPipelineStages !== undefined && snapshot.customPipelineStages !== null) {
      setPipelineStagesList(parsePipelineStages(snapshot.customPipelineStages));
    }
  }, []);

  const refreshTaxonomies = useCallback(async () => {
    if (typeof window !== "undefined") {
      try {
        const cached = localStorage.getItem(STORAGE_KEY);
        if (cached) {
          applySnapshot(JSON.parse(cached));
        }
      } catch {}
    }

    try {
      const res = await fetch("/api/settings/chat", { cache: "no-store" });
      if (!res.ok) return;
      const text = await res.text();
      const data = text ? JSON.parse(text) : null;
      if (data?.success && data?.settings) {
        const snapshot: TaxonomiesSnapshot = {
          customGenres: data.settings.customGenres,
          customPublishingFormats: data.settings.customPublishingFormats,
          customPublishingPlatforms: data.settings.customPublishingPlatforms,
          customBookStageCategories: data.settings.customBookStageCategories,
          customPublishingServices: data.settings.customPublishingServices,
          customBookCoverStatuses: data.settings.customBookCoverStatuses,
          customPurchaseIntentOptions: data.settings.customPurchaseIntentOptions,
          customPipelineStages: data.settings.customPipelineStages,
        };
        applySnapshot(snapshot);
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
        } catch {}
      }
    } catch {}
  }, [applySnapshot]);

  useEffect(() => {
    refreshTaxonomies();

    const handleWindowEvent = (e: Event) => {
      const customEvt = e as CustomEvent<TaxonomiesSnapshot>;
      if (customEvt.detail) applySnapshot(customEvt.detail);
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          applySnapshot(JSON.parse(e.newValue));
        } catch {}
      }
    };

    window.addEventListener(WINDOW_EVENT, handleWindowEvent);
    window.addEventListener("storage", handleStorage);

    let channel: BroadcastChannel | null = null;
    try {
      if ("BroadcastChannel" in window) {
        channel = new BroadcastChannel(BROADCAST_CHANNEL);
        channel.onmessage = (msg) => {
          if (msg?.data) applySnapshot(msg.data);
        };
      }
    } catch {}

    return () => {
      window.removeEventListener(WINDOW_EVENT, handleWindowEvent);
      window.removeEventListener("storage", handleStorage);
      if (channel) {
        try {
          channel.close();
        } catch {}
      }
    };
  }, [applySnapshot, refreshTaxonomies]);

  return {
    genresList,
    publishingFormatsList,
    publishingPlatformsList,
    bookStageCategoriesList,
    servicesList,
    coverOptionsList,
    purchaseIntentOptionsList,
    pipelineStagesList,
    refreshTaxonomies,
  };
}
