"use client";

import React, { useState, useEffect, useRef } from "react";
import { LiveVisitor, LeadRecord, PipelineStage, BookProject, NegotiationLead } from "@/types/radar";
import { StaffUser } from "@/types/auth";
import { useAuth } from "@/context/AuthContext";
import { Portal } from "@/components/common/Portal";
import { getVisitorDisplayName } from "@/utils/visitorUtils";
import {
  UserPlus,
  UserCheck,
  X,
  Building2,
  Clock,
  Check,
  Plus,
  Trash2,
  Loader2,
  Phone,
  Mail,
  CalendarDays,
  HelpCircle,
  CheckCircle2,
  Globe,
  ShoppingCart,
  CreditCard,
  Users,
} from "lucide-react";
import {
  DEFAULT_GENRES,
  CONTACT_ROLE_GROUPS,
  WORD_COUNT_STATUS_OPTIONS,
} from "@/lib/taxonomies";
import {
  SUPPORTED_COUNTRIES,
  TIMEZONE_OPTIONS as SHARED_TIMEZONE_OPTIONS,
  SupportedCountry,
  getRegionsForCountry,
  inferCountryFromLocation,
} from "@/lib/locations";
import { useTaxonomies } from "@/hooks/useTaxonomies";

interface AddLeadModalProps {
  isOpen: boolean;
  onClose: () => void;
  visitor?: LiveVisitor | null;
  lead?: LeadRecord | NegotiationLead | null;
  currentUser?: StaffUser | null;
  chatTranscript?: string;
  onSaveLead: (
    lead: LeadRecord,
    visitorId?: string,
    routing?: "myself" | "general_pool"
  ) => void;
  onAddLead?: (lead: LiveVisitor) => void;
}

const LEAD_SOURCES = [
  "Manual Intake",
  "Inbound Live Chat",
  "Phone Call (Inbound)",
  "Email Inquiry",
  "Google Ads",
  "Meta Ads",
  "Referral",
  "Organic Search",
  "Cold Outbound",
  "Other",
] as const;

const BUSINESS_ROLE_VALUES = new Set(
  CONTACT_ROLE_GROUPS.flatMap((g) => g.options.filter((o) => o.isBusiness).map((o) => o.value))
);

const CUSTOM_REL_ROLE_VALUES = new Set(
  CONTACT_ROLE_GROUPS.flatMap((g) => g.options.filter((o) => o.needsCustomRelation).map((o) => o.value))
);

function calculateDefaultSlaDeadline(): string {
  const d = new Date(Date.now() + 48 * 60 * 60 * 1000);
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dayName = days[d.getDay()];
  const monthName = months[d.getMonth()];
  const dateNum = d.getDate();
  const hours = d.getHours();
  const mins = d.getMinutes().toString().padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  const hour12 = hours % 12 || 12;
  return `${dayName}, ${monthName} ${dateNum} at ${hour12}:${mins} ${ampm} (48h SLA)`;
}

export function AddLeadModal({
  isOpen,
  onClose,
  visitor,
  lead,
  currentUser,
  chatTranscript,
  onSaveLead,
  onAddLead,
}: AddLeadModalProps) {
  const existing: any = lead || visitor?.leadRecord;

  // 1. Identity & Contact (Prospect / Lead)
  const [fullName, setFullName] = useState("");
  const [isAuthor, setIsAuthor] = useState<boolean>(true);
  const [clientRole, setClientRole] = useState<string>("Author");
  const [authorNameActual, setAuthorNameActual] = useState<string>("");
  const [contactRelationDetail, setContactRelationDetail] = useState<string>("");
  const [showSecondaryContact, setShowSecondaryContact] = useState<boolean>(false);
  const [secondaryContactName, setSecondaryContactName] = useState<string>("");
  const [secondaryContactRelation, setSecondaryContactRelation] = useState<string>("");
  const [isBusinessInquiry, setIsBusinessInquiry] = useState<boolean>(false);
  const [businessName, setBusinessName] = useState<string>("");
  const [contactDesignation, setContactDesignation] = useState<string>("");
  const [decisionMakerRole, setDecisionMakerRole] = useState<string>("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [alternatePhones, setAlternatePhones] = useState<string[]>([]);
  const [emailAddress, setEmailAddress] = useState("");
  const [alternateEmails, setAlternateEmails] = useState<string[]>([]);
  const [locationCity, setLocationCity] = useState("");
  const [locationState, setLocationState] = useState("");
  const [locationCountry, setLocationCountry] = useState<SupportedCountry>("United States");
  const [timeZone, setTimeZone] = useState("EDT (Eastern Time)");

  // 2. Manuscript & Scope Details
  const [genre, setGenre] = useState("");
  const [wordCountStatus, setWordCountStatus] = useState<string>("known");
  const [currentWordCount, setCurrentWordCount] = useState<number | string>("");
  const [targetWordCount, setTargetWordCount] = useState<number | string>("");
  const [books, setBooks] = useState<BookProject[]>([]);
  const [publishingFormats, setPublishingFormats] = useState<string[]>([]);
  const [publishingPlatforms, setPublishingPlatforms] = useState<string[]>([]);
  const [servicesSelected, setServicesSelected] = useState<string[]>([]);

  const auth = useAuth();
  const brands = Array.isArray(auth?.brands) ? auth.brands : [];
  const users = Array.isArray(auth?.users) ? auth.users : [];

  // 3. Deal Economics, Payment Plan, Purchase Intent & Attribution
  const resolveCleanRepPersona = (brandIdHint?: string, brandNameHint?: string) => {
    const matchedBrandId =
      brandIdHint ||
      (brandNameHint
        ? brands.find(b => b?.name?.toLowerCase().trim() === brandNameHint.toLowerCase().trim())?.id
        : undefined);
    const bp = matchedBrandId
      ? currentUser?.brandPersonas?.find(p => p.brandId === matchedBrandId)?.pseudonymName
      : undefined;
    if (bp && bp !== "Pending Assignment") return bp;
    if (currentUser?.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment") {
      return currentUser.westernPersonaName;
    }
    return currentUser?.realFullName || "Senior Closer";
  };
  const currentUserPersona = resolveCleanRepPersona(visitor?.brandId, visitor?.brandName);
  const [paymentType, setPaymentType] = useState<"full" | "plan" | "tbd" | "na">("full");
  const [dealAmountTbd, setDealAmountTbd] = useState<boolean>(false);
  const [dealValue, setDealValue] = useState<number | string>("");
  const [depositRequirement, setDepositRequirement] = useState<number | string>("");
  const [upfrontTbd, setUpfrontTbd] = useState<boolean>(false);
  const [paymentPlanTbd, setPaymentPlanTbd] = useState<boolean>(false);
  const [paymentPlanTenure, setPaymentPlanTenure] = useState<string>("");
  const [tenureTbd, setTenureTbd] = useState<boolean>(false);
  const [paymentPlanMilestones, setPaymentPlanMilestones] = useState<string>("");
  const [milestonesTbd, setMilestonesTbd] = useState<boolean>(false);

  const [purchaseIntent, setPurchaseIntent] = useState<string>("");
  const [expectedPurchaseDate, setExpectedPurchaseDate] = useState<string>("");
  const [expectedPurchaseNote, setExpectedPurchaseNote] = useState<string>("");

  const [targetBrand, setTargetBrand] = useState("");
  const [assignedPersona, setAssignedPersona] = useState(currentUserPersona);
  const [leadSource, setLeadSource] = useState<LeadRecord["leadSource"]>("Manual Intake");
  const [routingDestination, setRoutingDestination] = useState<"myself" | "general_pool">("myself");

  // 4. Qualification & Pipeline Status
  const [pipelineStage, setPipelineStage] = useState<PipelineStage>("Hot Assigned");
  const [keyHurdleNote, setKeyHurdleNote] = useState("");
  const [followupSlaDeadline, setFollowupSlaDeadline] = useState(calculateDefaultSlaDeadline());

  // 5. Conversation History & Chat Transcript
  const [chatHistory, setChatHistory] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Dynamic Taxonomies (live-synced with Settings)
  const {
    genresList,
    publishingFormatsList,
    publishingPlatformsList,
    bookStageCategoriesList,
    servicesList,
    purchaseIntentOptionsList,
    pipelineStagesList,
    refreshTaxonomies,
  } = useTaxonomies();

  useEffect(() => {
    if (isOpen) {
      refreshTaxonomies();
    }
  }, [isOpen, refreshTaxonomies]);

  const availableBrandNames = Array.from(
    new Set([
      ...(Array.isArray(brands) ? brands.map(b => b?.name).filter(Boolean) : []),
      ...(visitor?.brandName ? [visitor.brandName] : []),
      ...(currentUser?.assignedBrandName ? [currentUser.assignedBrandName] : []),
      ...(targetBrand ? [targetBrand] : []),
    ].filter(Boolean) as string[])
  );

  const availableUsers = (Array.isArray(users) && users.length > 0)
    ? users.filter(u => u && u.id)
    : [];

  const lastInitializedKeyRef = useRef<string | null>(null);

  const parseAltList = (val: any): string[] => {
    if (!val) return [];
    if (Array.isArray(val)) return val.map(String).filter(Boolean);
    if (typeof val === "string") {
      try {
        const parsed = JSON.parse(val);
        return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [val];
      } catch {
        return val.split(",").map(s => s.trim()).filter(Boolean);
      }
    }
    return [];
  };

  useEffect(() => {
    if (!isOpen) {
      lastInitializedKeyRef.current = null;
      return;
    }

    const currentKey = `${lead?.id || visitor?.id || "new-lead"}-${isOpen}`;
    if (lastInitializedKeyRef.current === currentKey) {
      return;
    }
    lastInitializedKeyRef.current = currentKey;

    const initialBrandName =
      (lead as any)?.brandName ||
      (lead as any)?.targetBrand ||
      visitor?.brandName ||
      currentUser?.assignedBrandName ||
      (brands[0]?.name || "");

    if (existing) {
      const l: any = existing;
      const fName = l.fullName || l.authorName || visitor?.authorName || "";
      setFullName(fName);

      const authorFlag = l.isAuthor !== undefined ? Boolean(l.isAuthor) : true;
      setIsAuthor(authorFlag);
      const roleVal = l.clientRole || (authorFlag ? "Author" : "Secretary");
      setClientRole(roleVal);
      setAuthorNameActual(l.authorNameActual || "");
      setContactRelationDetail(l.contactRelationDetail || "");
      const hasSec = Boolean(l.secondaryContactName || l.secondaryContactRelation);
      setShowSecondaryContact(hasSec);
      setSecondaryContactName(l.secondaryContactName || "");
      setSecondaryContactRelation(l.secondaryContactRelation || "");
      const hasBiz = Boolean(l.businessName || l.contactDesignation || BUSINESS_ROLE_VALUES.has(roleVal));
      setIsBusinessInquiry(hasBiz);
      setBusinessName(l.businessName || "");
      setContactDesignation(l.contactDesignation || "");
      setDecisionMakerRole(l.decisionMakerRole || "");

      setPhoneNumber(l.phoneNumber || visitor?.phone || "");
      setAlternatePhones(parseAltList(l.alternatePhones));
      setEmailAddress(l.emailAddress || visitor?.email || "");
      setAlternateEmails(parseAltList(l.alternateEmails));
      setLocationCity(l.locationCity || visitor?.locationCity || "");
      const locSt = l.locationState || (l.locationStateOrCountry?.split(",")[0]?.trim()) || (visitor?.locationStateOrCountry?.split(",")[0]?.trim() || "");
      setLocationState(locSt);
      const inferredCountry = inferCountryFromLocation(
        l.locationCountry,
        l.locationStateOrCountry || locSt,
        l.timeZone || visitor?.localTimeZone,
        l.phoneNumber || visitor?.phone
      );
      setLocationCountry(inferredCountry);
      setTimeZone(l.timeZone || visitor?.localTimeZone || "EDT (Eastern Time)");
      setGenre(l.genre || visitor?.manuscript?.genre || genresList[0] || DEFAULT_GENRES[0]);

      const wCount = Number(l.currentWordCount) || 0;
      const tCount = Number(l.targetWordCount || l.wordCount) || 0;
      setCurrentWordCount(wCount > 0 ? wCount : "");
      setTargetWordCount(tCount > 0 ? tCount : "");
      setWordCountStatus(l.wordCountStatus || (tCount > 0 ? "known" : "tbd"));

      setPublishingFormats(parseAltList(l.publishingFormats));
      setPublishingPlatforms(parseAltList(l.publishingPlatforms));
      setServicesSelected(parseAltList(l.servicesSelected));

      const dVal = Number(l.dealValue) || 0;
      const depVal = Number(l.depositRequirement) || 0;
      const dvStatus = l.dealValueStatus || (dVal > 0 ? "fixed" : "tbd");
      const pType: "full" | "plan" | "tbd" | "na" =
        l.paymentType === "plan" || l.paymentType === "full" || l.paymentType === "tbd" || l.paymentType === "na"
          ? l.paymentType
          : dvStatus === "tbd"
          ? "tbd"
          : dvStatus === "na"
          ? "na"
          : l.paymentPlanTenure || l.paymentPlanMilestones || (dVal > 0 && depVal > 0 && depVal < dVal)
          ? "plan"
          : "full";

      setPaymentType(pType);
      setDealValue(dVal > 0 ? dVal : "");
      setDepositRequirement(depVal > 0 ? depVal : "");
      setDealAmountTbd(dvStatus === "tbd" && (pType === "full" || pType === "plan"));
      setPaymentPlanTbd(Boolean(l.paymentPlanTbd));
      setUpfrontTbd(Boolean(l.paymentPlanTbd) || (pType === "plan" && depVal === 0 && dvStatus === "tbd"));
      setTenureTbd(l.paymentPlanTenure === "To Be Decided");
      setPaymentPlanTenure(l.paymentPlanTenure && l.paymentPlanTenure !== "To Be Decided" ? l.paymentPlanTenure : "");
      setMilestonesTbd(l.paymentPlanMilestones === "To Be Decided");
      setPaymentPlanMilestones(l.paymentPlanMilestones && l.paymentPlanMilestones !== "To Be Decided" ? l.paymentPlanMilestones : "");

      const expDate = l.expectedPurchaseDate
        ? new Date(l.expectedPurchaseDate).toISOString().split("T")[0]
        : "";
      setExpectedPurchaseDate(expDate);
      setExpectedPurchaseNote(l.expectedPurchaseNote || "");
      setPurchaseIntent(l.purchaseIntent || (expDate || l.expectedPurchaseNote ? (purchaseIntentOptionsList[1]?.label || "") : ""));

      const resolvedBrandName = l.targetBrand || l.brandName || initialBrandName;
      setTargetBrand(resolvedBrandName);
      const rawExistingPersona = l.assignedPersona || l.closerPersona || visitor?.assignedRepName || "";
      setAssignedPersona(
        rawExistingPersona && rawExistingPersona !== "Pending Assignment"
          ? rawExistingPersona
          : resolveCleanRepPersona(visitor?.brandId, resolvedBrandName)
      );
      setLeadSource(l.leadSource || (l.visitorId ? "Inbound Live Chat" : "Manual Intake"));
      setRoutingDestination(l.routingDestination || "myself");
      setPipelineStage(l.pipelineStage || "Hot Assigned");
      setKeyHurdleNote(l.keyHurdleNote || "");
      setFollowupSlaDeadline(l.followupSlaDeadline || calculateDefaultSlaDeadline());
      setChatHistory(l.chatHistory || chatTranscript || "");

      if (Array.isArray(l.books) && l.books.length > 0) {
        setBooks(
          l.books.map((b: any) => ({
            ...b,
            bookStages: b.bookStages || l.bookStages || {},
          }))
        );
      } else if (Array.isArray(visitor?.books) && visitor.books.length > 0) {
        setBooks(visitor.books);
      } else {
        const defaultGenre = l.genre || visitor?.manuscript?.genre || genresList[0] || DEFAULT_GENRES[0];
        const defaultWords = Number(l.targetWordCount || l.wordCount || l.currentWordCount || visitor?.manuscript?.estimatedWordCount || 0);
        const defaultStage = visitor?.manuscript?.currentStage || "In Writing (Rough Draft)";
        const defaultGoal = visitor?.manuscript?.publishingGoal || "";
        setBooks([
          {
            id: `book-${Date.now()}-1`,
            title: "",
            genre: defaultGenre,
            currentStage: defaultStage,
            estimatedWordCount: defaultWords,
            targetWordCount: defaultWords > 0 ? defaultWords : undefined,
            publishingGoal: defaultGoal,
            bookStages: l.bookStages || {},
          },
        ]);
      }
    } else if (visitor) {
      let preChatName = "";
      if (visitor.preChatDataJson) {
        try {
          const parsed = JSON.parse(visitor.preChatDataJson);
          if (typeof parsed?.name === "string" && parsed.name.trim()) {
            preChatName = parsed.name.trim();
          }
        } catch {}
      }
      const isPlaceholder = !visitor.authorName ||
        /(Casual|PreChat|Confirmed|Anonymous|New|Test)\s*Author/i.test(visitor.authorName) ||
        /^Visitor\s*#?\d+/i.test(visitor.authorName);

      setFullName(isPlaceholder ? preChatName : visitor.authorName);
      setIsAuthor(true);
      setClientRole("Author");
      setAuthorNameActual("");
      setContactRelationDetail("");
      setShowSecondaryContact(false);
      setSecondaryContactName("");
      setSecondaryContactRelation("");
      setIsBusinessInquiry(false);
      setBusinessName("");
      setContactDesignation("");
      setDecisionMakerRole("");
      setPhoneNumber(visitor.phone || "");
      setAlternatePhones([]);
      setEmailAddress(visitor.email || "");
      setAlternateEmails([]);

      const isDefaultAustin = (visitor.locationCity === "Austin" && (visitor.locationStateOrCountry === "TX, USA" || visitor.locationStateOrCountry === "TX" || !visitor.locationStateOrCountry)) && !visitor.leadRecord?.locationCity;
      setLocationCity(isDefaultAustin ? "" : (visitor.locationCity || ""));
      const detectedState = isDefaultAustin ? "" : (visitor.locationStateOrCountry?.split(",")[0]?.trim() || "");
      setLocationState(detectedState);
      const detectedCountry = isDefaultAustin
        ? "United States"
        : inferCountryFromLocation(
            null,
            visitor.locationStateOrCountry,
            visitor.localTimeZone,
            visitor.phone
          );
      setLocationCountry(detectedCountry);
      setTimeZone(
        isDefaultAustin
          ? "EDT (Eastern Time)"
          : detectedCountry === "United Kingdom" && (!visitor.localTimeZone || visitor.localTimeZone === "EDT")
          ? "GMT / BST (United Kingdom — London)"
          : (visitor.localTimeZone || "EDT (Eastern Time)")
      );
      setGenre(visitor.manuscript?.genre || genresList[0] || DEFAULT_GENRES[0]);

      const estWord = visitor.manuscript?.estimatedWordCount || 0;
      setCurrentWordCount("");
      setTargetWordCount(estWord > 0 ? estWord : "");
      setWordCountStatus(estWord > 0 ? "known" : "tbd");

      setTargetBrand(initialBrandName);
      setAssignedPersona(resolveCleanRepPersona(visitor?.brandId, initialBrandName));
      setLeadSource(
        visitor.id?.trim()
          ? (visitor.referralSource || "Inbound Live Chat")
          : visitor.email
          ? "Email Inquiry"
          : "Manual Intake"
      );
      setPaymentType("tbd");
      setDealAmountTbd(true);
      setDealValue("");
      setDepositRequirement("");
      setUpfrontTbd(false);
      setPaymentPlanTbd(false);
      setPaymentPlanTenure("");
      setTenureTbd(false);
      setPaymentPlanMilestones("");
      setMilestonesTbd(false);
      setPurchaseIntent("");
      setExpectedPurchaseDate("");
      setExpectedPurchaseNote("");
      setRoutingDestination("myself");
      setPipelineStage("Hot Assigned");
      setKeyHurdleNote("");
      setFollowupSlaDeadline(calculateDefaultSlaDeadline());
      setChatHistory(chatTranscript || "");
      setPublishingFormats([]);
      setPublishingPlatforms([]);
      setServicesSelected([]);
      if (Array.isArray(visitor.books) && visitor.books.length > 0) {
        setBooks(visitor.books);
        setGenre(visitor.books[0].genre || visitor.manuscript?.genre || genresList[0] || DEFAULT_GENRES[0]);
      } else {
        const estWordCount = visitor.manuscript?.estimatedWordCount || 0;
        const initialGenre = visitor.manuscript?.genre || genresList[0] || DEFAULT_GENRES[0];
        const initialStage = visitor.manuscript?.currentStage || "In Writing (Rough Draft)";
        const initialGoal = visitor.manuscript?.publishingGoal || "";
        setBooks([
          {
            id: `book-${Date.now()}-1`,
            title: "",
            genre: initialGenre,
            currentStage: initialStage,
            estimatedWordCount: estWordCount,
            targetWordCount: estWordCount > 0 ? estWordCount : undefined,
            publishingGoal: initialGoal,
            bookStages: {},
          },
        ]);
      }
    } else {
      setFullName("");
      setIsAuthor(true);
      setClientRole("Author");
      setAuthorNameActual("");
      setContactRelationDetail("");
      setShowSecondaryContact(false);
      setSecondaryContactName("");
      setSecondaryContactRelation("");
      setIsBusinessInquiry(false);
      setBusinessName("");
      setContactDesignation("");
      setDecisionMakerRole("");
      setPhoneNumber("");
      setAlternatePhones([]);
      setEmailAddress("");
      setAlternateEmails([]);
      setLocationCity("");
      setLocationState("");
      setLocationCountry("United States");
      setTimeZone("EDT (Eastern Time)");
      setGenre(genresList[0] || DEFAULT_GENRES[0]);
      setCurrentWordCount("");
      setTargetWordCount("");
      setWordCountStatus("known");
      setPaymentType("full");
      setDealAmountTbd(false);
      setDealValue("");
      setDepositRequirement("");
      setUpfrontTbd(false);
      setPaymentPlanTbd(false);
      setPaymentPlanTenure("");
      setTenureTbd(false);
      setPaymentPlanMilestones("");
      setMilestonesTbd(false);
      setPurchaseIntent("");
      setExpectedPurchaseDate("");
      setExpectedPurchaseNote("");
      setRoutingDestination("myself");
      setPipelineStage("Hot Assigned");
      setTargetBrand(initialBrandName);
      setAssignedPersona(resolveCleanRepPersona(undefined, initialBrandName));
      setLeadSource("Manual Intake");
      setKeyHurdleNote("");
      setFollowupSlaDeadline(calculateDefaultSlaDeadline());
      setChatHistory(chatTranscript || "");
      setPublishingFormats([]);
      setPublishingPlatforms([]);
      setServicesSelected([]);
      setBooks([
        {
          id: `book-${Date.now()}-1`,
          title: "",
          genre: genresList[0] || DEFAULT_GENRES[0],
          currentStage: "In Writing (Rough Draft)",
          estimatedWordCount: 0,
          targetWordCount: undefined,
          publishingGoal: "",
          bookStages: {},
        },
      ]);
    }
  }, [visitor, lead, isOpen, chatTranscript]);

  if (!isOpen) return null;

  const activeRegionsList = getRegionsForCountry(locationCountry);
  const activeCountryMeta = SUPPORTED_COUNTRIES.find((c) => c.value === locationCountry) || SUPPORTED_COUNTRIES[0];

  const handleCountryChange = (nextCountry: SupportedCountry) => {
    setLocationCountry(nextCountry);
    setLocationState("");
    if (nextCountry === "United Kingdom") {
      setTimeZone("GMT / BST (United Kingdom — London)");
    } else if (nextCountry === "Canada") {
      setTimeZone("EDT (Eastern Time)");
    } else if (nextCountry === "United States") {
      setTimeZone("EDT (Eastern Time)");
    }
  };

  const handleStateChange = (stateName: string) => {
    setLocationState(stateName);
    const matched = activeRegionsList.find(
      s => s.name.toLowerCase() === stateName.toLowerCase() || s.code.toLowerCase() === stateName.toLowerCase()
    );
    if (matched) {
      setTimeZone(matched.tz);
    }
  };

  const handleRoleChange = (nextRole: string) => {
    setClientRole(nextRole);
    const isDirect = nextRole === "Author";
    setIsAuthor(isDirect);
    if (BUSINESS_ROLE_VALUES.has(nextRole)) {
      setIsBusinessInquiry(true);
    }
  };

  const handleDealValueChange = (valStr: string) => {
    setDealValue(valStr);
    const num = Number(valStr);
    if (paymentType === "full") {
      setDepositRequirement(!isNaN(num) && num > 0 ? num : "");
    } else if (paymentType === "plan" && !upfrontTbd && !paymentPlanTbd) {
      if (!isNaN(num) && num > 0 && !depositRequirement) {
        setDepositRequirement(Math.round(num * 0.5));
      }
    }
  };

  const togglePublishingFormat = (fmt: string) => {
    setPublishingFormats(prev => {
      const arr = Array.isArray(prev) ? prev : [];
      return arr.includes(fmt) ? arr.filter(f => f !== fmt) : [...arr, fmt];
    });
  };

  const togglePublishingPlatform = (plat: string) => {
    setPublishingPlatforms(prev => {
      const arr = Array.isArray(prev) ? prev : [];
      return arr.includes(plat) ? arr.filter(p => p !== plat) : [...arr, plat];
    });
  };

  const toggleService = (srv: string) => {
    setServicesSelected(prev => {
      const arr = Array.isArray(prev) ? prev : [];
      return arr.includes(srv) ? arr.filter(s => s !== srv) : [...arr, srv];
    });
  };

  const recalculateFromBooks = (bookList: BookProject[]) => {
    if (!bookList || bookList.length === 0) return;
    const totalWords = bookList.reduce(
      (acc, b) => acc + (Number(b.targetWordCount || b.estimatedWordCount) || 0),
      0
    );
    if (totalWords > 0) {
      setTargetWordCount(totalWords);
    }
    const uniqueGenres = Array.from(new Set(bookList.map(b => b.genre).filter(Boolean)));
    if (uniqueGenres.length > 0) {
      setGenre(uniqueGenres.join(", "));
    }
  };

  const handleAddBook = () => {
    const nextNum = books.length + 1;
    const newBook: BookProject = {
      id: `book-${Date.now()}-${nextNum}`,
      title: `Book Project ${nextNum}`,
      genre: genresList[0] || DEFAULT_GENRES[0],
      currentStage: "In Writing (Rough Draft)",
      estimatedWordCount: 0,
      targetWordCount: 0,
      publishingGoal: "",
      bookStages: {},
    };
    const updated = [...books, newBook];
    setBooks(updated);
    recalculateFromBooks(updated);
  };

  const handleRemoveBook = (index: number) => {
    const updated = books.filter((_, i) => i !== index);
    setBooks(updated);
    recalculateFromBooks(updated);
  };

  const handleUpdateBook = (index: number, updates: Partial<BookProject>) => {
    const updated = books.map((b, i) => (i === index ? { ...b, ...updates } : b));
    setBooks(updated);
    recalculateFromBooks(updated);
  };

  const handleUpdateBookCategoryStage = (bookIdx: number, categoryName: string, optionValue: string, isFirstCategory: boolean) => {
    const book = books[bookIdx];
    const nextStages = { ...(book.bookStages || {}) };
    if (optionValue) {
      nextStages[categoryName] = optionValue;
    } else {
      delete nextStages[categoryName];
    }
    handleUpdateBook(bookIdx, {
      bookStages: nextStages,
      ...(isFirstCategory && optionValue ? { currentStage: optionValue } : {}),
    });
  };

  const setQuickPurchaseDays = (days: number) => {
    const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    setExpectedPurchaseDate(d.toISOString().split("T")[0]);
  };

  const setQuickPurchaseNextMonth = () => {
    const now = new Date();
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    setExpectedPurchaseDate(nextMonth.toISOString().split("T")[0]);
  };

  const selectedIntentOption = purchaseIntentOptionsList.find(
    (o) => o.label === purchaseIntent || o.id === purchaseIntent
  );

  const selectedWordCountMeta = WORD_COUNT_STATUS_OPTIONS.find((o) => o.id === wordCountStatus);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName?.trim() || isSubmitting) return;
    setIsSubmitting(true);

    try {
      const currentBooks = Array.isArray(books) ? books : [];
      const numTargetWords = Number(targetWordCount) || 0;
      const calculatedTargetWords = currentBooks.length > 0
        ? currentBooks.reduce((acc, b) => acc + (Number(b.estimatedWordCount || b.targetWordCount) || 0), 0)
        : numTargetWords;

      const calculatedGenre = currentBooks.length > 0
        ? Array.from(new Set(currentBooks.map(b => b.genre).filter(Boolean))).join(", ")
        : (genre || DEFAULT_GENRES[0]);

      const aggregatedBookStages: Record<string, string> = {};
      currentBooks.forEach((b) => {
        if (b.bookStages) {
          Object.entries(b.bookStages).forEach(([k, v]) => {
            if (v && !aggregatedBookStages[k]) aggregatedBookStages[k] = v;
          });
        }
      });

      const derivedDealValueStatus: "fixed" | "tbd" | "na" =
        paymentType === "na"
          ? "na"
          : paymentType === "tbd" || paymentPlanTbd || dealAmountTbd
          ? "tbd"
          : "fixed";

      const numDealValue = derivedDealValueStatus === "fixed" ? Number(dealValue) || 0 : 0;
      const numDeposit =
        derivedDealValueStatus === "na" || paymentPlanTbd || upfrontTbd
          ? 0
          : paymentType === "full"
          ? numDealValue
          : derivedDealValueStatus === "fixed"
          ? Number(depositRequirement) || 0
          : 0;

      const allowNumbers = selectedWordCountMeta?.allowNumbers ?? true;
      const numCurrentWords = allowNumbers ? Number(currentWordCount) || 0 : 0;
      const finalTargetWords = allowNumbers ? (calculatedTargetWords || numTargetWords) : 0;

      const finalTenure =
        paymentType === "plan"
          ? paymentPlanTbd || tenureTbd
            ? "To Be Decided"
            : paymentPlanTenure.trim() || undefined
          : undefined;

      const finalMilestones =
        paymentType === "plan"
          ? paymentPlanTbd || milestonesTbd
            ? "To Be Decided"
            : paymentPlanMilestones.trim() || undefined
          : undefined;

      const resolvedVisitorId = visitor?.id || (lead as any)?.visitorId;

      const shouldPersistDate = Boolean(
        selectedIntentOption ? selectedIntentOption.requiresDate : expectedPurchaseDate
      );
      const shouldPersistNote = Boolean(
        selectedIntentOption ? selectedIntentOption.requiresNote : expectedPurchaseNote
      );

      const leadRecord: LeadRecord = {
        id: existing?.id || `lead-rec-${Date.now()}`,
        visitorId: resolvedVisitorId,
        fullName: (fullName || "").trim(),
        isAuthor,
        clientRole: clientRole.trim() || (isAuthor ? "Author" : "Representative"),
        authorNameActual: !isAuthor ? (authorNameActual.trim() || undefined) : undefined,
        contactRelationDetail: contactRelationDetail.trim() || undefined,
        secondaryContactName: showSecondaryContact ? (secondaryContactName.trim() || undefined) : undefined,
        secondaryContactRelation: showSecondaryContact ? (secondaryContactRelation.trim() || undefined) : undefined,
        businessName: isBusinessInquiry ? (businessName.trim() || undefined) : undefined,
        contactDesignation: isBusinessInquiry ? (contactDesignation.trim() || undefined) : undefined,
        decisionMakerRole: decisionMakerRole || undefined,
        phoneNumber: (phoneNumber || "").trim(),
        alternatePhones: alternatePhones.filter(p => p.trim().length > 0),
        emailAddress: (emailAddress || "").trim(),
        alternateEmails: alternateEmails.filter(e => e.trim().length > 0),
        locationCity: (locationCity || "").trim(),
        locationState: (locationState || "").trim(),
        locationCountry: locationCountry || "United States",
        timeZone: (timeZone || "EDT (Eastern Time)").trim(),
        genre: calculatedGenre,
        currentWordCount: numCurrentWords,
        targetWordCount: finalTargetWords,
        wordCountStatus,
        publishingFormats: Array.isArray(publishingFormats) ? publishingFormats : [],
        publishingPlatforms: Array.isArray(publishingPlatforms) ? publishingPlatforms : [],
        bookStages: aggregatedBookStages,
        servicesSelected: Array.isArray(servicesSelected) ? servicesSelected : [],
        dealValue: numDealValue,
        dealValueStatus: derivedDealValueStatus,
        depositRequirement: numDeposit,
        paymentType,
        paymentPlanTbd: paymentType === "plan" && paymentPlanTbd,
        paymentPlanTenure: finalTenure || null,
        paymentPlanMilestones: finalMilestones || null,
        purchaseIntent: purchaseIntent || null,
        expectedPurchaseDate: shouldPersistDate && expectedPurchaseDate ? expectedPurchaseDate : null,
        expectedPurchaseNote: shouldPersistNote && expectedPurchaseNote.trim() ? expectedPurchaseNote.trim() : null,
        targetBrand: targetBrand || availableBrandNames[0] || "Publishing Brand",
        assignedCloserId: currentUser?.id,
        assignedPersona: assignedPersona || currentUserPersona,
        leadSource: leadSource || (resolvedVisitorId ? "Inbound Live Chat" : "Manual Intake"),
        routingDestination: routingDestination || "myself",
        pipelineStage: pipelineStage || "Hot Assigned",
        keyHurdleNote: (keyHurdleNote || "").trim(),
        followupSlaDeadline: followupSlaDeadline || calculateDefaultSlaDeadline(),
        chatHistory: (chatHistory || "").trim(),
        books: currentBooks.length > 0 ? currentBooks : undefined,
        createdAt: existing?.createdAt || new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        updatedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };

      if (onSaveLead) {
        await Promise.resolve(onSaveLead(leadRecord, resolvedVisitorId, routingDestination));
      } else if (onAddLead && visitor) {
        await Promise.resolve(
          onAddLead({
            ...visitor,
            authorName: leadRecord.fullName,
            leadRecord,
          })
        );
      }

      onClose();
    } catch (err) {
      console.error("Failed to save lead:", err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/40 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-3xl border border-slate-200/90 shadow-2xl max-w-3xl w-full flex flex-col max-h-[92vh] text-left animate-in zoom-in-95 overflow-hidden">
        {/* Header */}
        <div className="h-16 px-6 border-b border-slate-200 flex items-center justify-between shrink-0 bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 shadow-xs shrink-0">
              {existing ? <UserCheck className="w-5 h-5 text-emerald-600" /> : <UserPlus className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-extrabold text-slate-900 truncate">
                  {existing
                    ? `Edit Prospect / Lead: ${(existing as any).fullName || (existing as any).authorName || fullName || "Lead"}`
                    : "Add New Prospect / Lead"}
                </h3>
                {existing && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                    Qualified Lead
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6 text-xs chat-scrollbar">
          {/* SECTION 1: Identity & Contact */}
          <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200/70 pb-2">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center text-[10px]">
                  1
                </span>
                <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                  Prospect / Lead Identity &amp; Contact
                </h4>
              </div>
            </div>

            {/* Is Contact the Author Toggle + Comprehensive Relationship Dropdown */}
            <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <span className="text-[11px] font-bold text-slate-800 block">
                    Is this primary contact the actual author?
                  </span>
                </div>
                <div className="flex items-center gap-1.5 bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAuthor(true);
                      setClientRole("Author");
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      isAuthor
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Yes, Direct Author
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAuthor(false);
                      if (clientRole === "Author") {
                        setClientRole("Secretary");
                      }
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      !isAuthor
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    No, Representative / Corporate Client
                  </button>
                </div>
              </div>

              {/* Contact Role / Relation Dropdown (All Roles Including Author, Family, Staff, Employee, Business) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">
                    Contact Role / Relation to Author
                  </label>
                  <select
                    value={clientRole}
                    onChange={(e) => handleRoleChange(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  >
                    {CONTACT_ROLE_GROUPS.map((grp) => (
                      <optgroup key={grp.group} label={grp.group}>
                        {grp.options.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">
                    Decision-Making Authority (Optional)
                  </label>
                  <select
                    value={decisionMakerRole}
                    onChange={(e) => setDecisionMakerRole(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  >
                    <option value="">Not Specified</option>
                    <option value="Primary Decision Maker">Primary Decision Maker</option>
                    <option value="Joint Decision (With Author / Family)">Joint Decision (With Author / Family)</option>
                    <option value="Needs Approval From Author / Boss">Needs Approval From Author / Principal</option>
                  </select>
                </div>
              </div>

              {/* If Any Other Family Member / Friend / Other, specify relation */}
              {CUSTOM_REL_ROLE_VALUES.has(clientRole) && (
                <div className="animate-in fade-in">
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">
                    Specify Relation with Author (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Uncle, Cousin, Nephew, Literary Trustee..."
                    value={contactRelationDetail}
                    onChange={(e) => setContactRelationDetail(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  />
                </div>
              )}

              {/* When Representative / Non-Author: Optional Actual Author Name */}
              {!isAuthor && (
                <div className="animate-in fade-in pt-1">
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">
                    Actual Author Name (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Dr. Johnathan Vance (leave blank if unknown)"
                    value={authorNameActual}
                    onChange={(e) => setAuthorNameActual(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  />
                </div>
              )}

              {/* Optional Toggles Row: Business Inquiry & Additional Person */}
              <div className="flex flex-wrap items-center gap-4 pt-1.5 border-t border-slate-100">
                <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isBusinessInquiry}
                    onChange={(e) => setIsBusinessInquiry(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <Building2 className="w-3.5 h-3.5 text-slate-500" />
                  <span>Business / Corporate Organization Involved</span>
                </label>

                <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showSecondaryContact}
                    onChange={(e) => setShowSecondaryContact(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <Users className="w-3.5 h-3.5 text-slate-500" />
                  <span>Add Other Person + Relation with Author (Optional)</span>
                </label>
              </div>

              {/* Business / Organization Fields */}
              {isBusinessInquiry && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 animate-in fade-in">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">
                      Business / Organization Name (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Acme Publishing Group LLC"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">
                      Speaking Person / Designation (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. VP of Marketing, Executive Secretary, Operations Lead"
                      value={contactDesignation}
                      onChange={(e) => setContactDesignation(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    />
                  </div>
                </div>
              )}

              {/* Secondary / Other Person Name + Relation with Author */}
              {showSecondaryContact && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-indigo-50/50 border border-indigo-200/80 animate-in fade-in">
                  <div>
                    <label className="block text-[10px] font-bold text-indigo-900 mb-1">
                      Other Person Full Name (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Maria Vance"
                      value={secondaryContactName}
                      onChange={(e) => setSecondaryContactName(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-indigo-900 mb-1">
                      Relation with Author (Optional)
                    </label>
                    <input
                      type="text"
                      list="secondary-relation-suggestions"
                      placeholder="e.g. Wife, Secretary, Co-Author, Son, Business Partner"
                      value={secondaryContactRelation}
                      onChange={(e) => setSecondaryContactRelation(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    />
                    <datalist id="secondary-relation-suggestions">
                      {CONTACT_ROLE_GROUPS.flatMap((g) => g.options).map((o) => (
                        <option key={o.value} value={o.value} />
                      ))}
                    </datalist>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {/* Full Name */}
              <div className="md:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Primary Contact Full Name * { !isAuthor && "(Person Talking)" }
                </label>
                <input
                  type="text"
                  required
                  placeholder={isAuthor ? "e.g. Robert Vance" : "e.g. Sarah Jenkins (Representative / Contact)"}
                  value={fullName}
                  onChange={e => setFullName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 font-semibold"
                />
                {/^Visitor\s*#?\d+/i.test(fullName.trim()) && (
                  <p className="text-[10px] font-semibold text-amber-700 mt-1">
                    Enter the lead&apos;s actual name above so it replaces &ldquo;{fullName.trim()}&rdquo; in the chatbox and sidebar.
                  </p>
                )}
              </div>

              {/* Primary Phone Number & Alternate Phones */}
              <div className="space-y-2">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                      <Phone className="w-3 h-3 text-slate-500" />
                      <span>Primary Phone Number</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setAlternatePhones(prev => [...prev, ""])}
                      className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-0.5 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Alternate Phone</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    placeholder={activeCountryMeta.phonePlaceholder}
                    value={phoneNumber}
                    onChange={e => setPhoneNumber(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  />
                </div>

                {alternatePhones.map((altPhone, idx) => (
                  <div key={idx} className="flex items-center gap-1.5 animate-in fade-in">
                    <input
                      type="text"
                      placeholder={`Alt Phone #${idx + 1} (e.g. Mobile, Office)`}
                      value={altPhone}
                      onChange={e => {
                        const val = e.target.value;
                        setAlternatePhones(prev => prev.map((p, i) => (i === idx ? val : p)));
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setAlternatePhones(prev => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
                      title="Remove alternate phone"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Primary Email Address & Alternate Emails */}
              <div className="space-y-2">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                      <Mail className="w-3 h-3 text-slate-500" />
                      <span>Primary Email Address</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setAlternateEmails(prev => [...prev, ""])}
                      className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-0.5 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Alternate Email</span>
                    </button>
                  </div>
                  <input
                    type="email"
                    placeholder="e.g. prospect@example.com"
                    value={emailAddress}
                    onChange={e => setEmailAddress(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  />
                </div>

                {alternateEmails.map((altEmail, idx) => (
                  <div key={idx} className="flex items-center gap-1.5 animate-in fade-in">
                    <input
                      type="email"
                      placeholder={`Alt Email #${idx + 1} (e.g. assistant@company.com)`}
                      value={altEmail}
                      onChange={e => {
                        const val = e.target.value;
                        setAlternateEmails(prev => prev.map((em, i) => (i === idx ? val : em)));
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setAlternateEmails(prev => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
                      title="Remove alternate email"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Location (Country, City, State/Province/Region) & Timezone */}
              <div className="md:col-span-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Country
                    </label>
                    <select
                      value={locationCountry}
                      onChange={e => handleCountryChange(e.target.value as SupportedCountry)}
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    >
                      {SUPPORTED_COUNTRIES.map(c => (
                        <option key={c.value} value={c.value}>
                          {c.flag} {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      City
                    </label>
                    <input
                      type="text"
                      placeholder={
                        locationCountry === "Canada"
                          ? "e.g. Toronto, Vancouver"
                          : locationCountry === "United Kingdom"
                          ? "e.g. London, Manchester"
                          : "e.g. Austin"
                      }
                      value={locationCity}
                      onChange={e => setLocationCity(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {activeCountryMeta.regionLabel}
                    </label>
                    {activeRegionsList.length > 0 ? (
                      <select
                        value={locationState}
                        onChange={e => handleStateChange(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                      >
                        <option value="">Select {activeCountryMeta.regionLabel}...</option>
                        {locationState && !activeRegionsList.some(r => r.name.toLowerCase() === locationState.toLowerCase()) && (
                          <option value={locationState}>{locationState}</option>
                        )}
                        {activeRegionsList.map(s => (
                          <option key={s.code} value={s.name}>
                            {s.name} ({s.code})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        placeholder="State / Province / Region"
                        value={locationState}
                        onChange={e => setLocationState(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Timezone (Auto-Filled)
                    </label>
                    <select
                      value={timeZone}
                      onChange={e => setTimeZone(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-indigo-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    >
                      {SHARED_TIMEZONE_OPTIONS.map(tz => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                      {!SHARED_TIMEZONE_OPTIONS.includes(timeZone) && timeZone && (
                        <option value={timeZone}>{timeZone}</option>
                      )}
                    </select>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 2: Manuscript & Book Projects */}
          <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200/70 pb-2.5 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center text-[10px]">
                  2
                </span>
                <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                  Manuscript &amp; Book Projects
                </h4>
                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {books.length} {books.length === 1 ? "Book Project" : "Book Projects"}
                </span>
              </div>

              <button
                type="button"
                onClick={handleAddBook}
                className="px-2.5 py-1 rounded-xl bg-white hover:bg-slate-100 text-indigo-700 border border-indigo-200 font-extrabold text-[11px] shadow-2xs transition flex items-center gap-1 cursor-pointer"
                title="Add another book to this prospect's scope"
              >
                <Plus className="w-3.5 h-3.5 text-indigo-600" />
                <span>Add Book</span>
              </button>
            </div>

            {/* Book Project Cards */}
            <div className="space-y-3">
              {books.map((b, idx) => (
                <div
                  key={b.id || idx}
                  className="p-3.5 rounded-xl bg-white border border-slate-200/90 shadow-2xs space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                        Book #{idx + 1}
                      </span>
                      <input
                        type="text"
                        value={b.title}
                        onChange={e => handleUpdateBook(idx, { title: e.target.value })}
                        placeholder={`Book ${idx + 1} Title (e.g. My Life Story)`}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-bold text-slate-900 flex-1 min-w-0 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                    {books.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveBook(idx)}
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
                        title="Remove book"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                    <div>
                      <label className="text-[10px] font-bold text-slate-600 block mb-1">Genre</label>
                      <select
                        value={b.genre || genresList[0] || DEFAULT_GENRES[0]}
                        onChange={e => handleUpdateBook(idx, { genre: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      >
                        {b.genre && !genresList.includes(b.genre) && (
                          <option value={b.genre}>{b.genre}</option>
                        )}
                        {genresList.map(g => (
                          <option key={g} value={g}>{g}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold text-slate-600 block mb-1">Target Words</label>
                      <input
                        type="number"
                        step={1000}
                        value={b.targetWordCount || b.estimatedWordCount || ""}
                        placeholder="e.g. 50000"
                        onChange={e => {
                          const val = Number(e.target.value) || 0;
                          handleUpdateBook(idx, { estimatedWordCount: val, targetWordCount: val });
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>

                    <div>
                      <label className="text-[10px] font-bold text-slate-600 block mb-1">Publishing Goal Note</label>
                      <input
                        type="text"
                        value={b.publishingGoal || ""}
                        placeholder="e.g. Global distribution & print"
                        onChange={e => handleUpdateBook(idx, { publishingGoal: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  {/* Dynamic Categorized Book Stages (Editable in Settings) */}
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                        Stage of Book (Configurable Categories)
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {bookStageCategoriesList.map((cat, catIdx) => {
                        const currentSelection =
                          b.bookStages?.[cat.name] ||
                          (catIdx === 0 && b.currentStage ? b.currentStage : "");
                        return (
                          <div key={cat.id}>
                            <label className="text-[10px] font-bold text-slate-700 block mb-1">
                              {cat.name}
                            </label>
                            <select
                              value={currentSelection}
                              onChange={(e) =>
                                handleUpdateBookCategoryStage(idx, cat.name, e.target.value, catIdx === 0)
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:bg-white"
                            >
                              <option value="">Select {cat.name}...</option>
                              {currentSelection && !cat.options.includes(currentSelection) && (
                                <option value={currentSelection}>{currentSelection}</option>
                              )}
                              {cat.options.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {books.length > 1 && (
              <div className="flex items-center justify-end pt-1">
                <div className="text-[11px] text-slate-500 font-medium">
                  Cumulative:{" "}
                  <strong className="text-indigo-700 font-mono font-bold">
                    {books.reduce((acc, b) => acc + (Number(b.targetWordCount || b.estimatedWordCount) || 0), 0).toLocaleString()} words
                  </strong>{" "}
                  across {books.length} books
                </div>
              </div>
            )}

            <div className="space-y-4 pt-2 border-t border-slate-200/70">
              {/* Word Count Status (Expanded Options) */}
              <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <label className="text-[11px] font-bold text-slate-700">
                    Word Count Status
                  </label>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {WORD_COUNT_STATUS_OPTIONS.map((opt) => {
                    const active = wordCountStatus === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setWordCountStatus(opt.id);
                          if (!opt.allowNumbers) {
                            setCurrentWordCount("");
                            setTargetWordCount("");
                          }
                        }}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer border text-left ${
                          active
                            ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                            : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {selectedWordCountMeta?.allowNumbers ? (
                  <div className="space-y-2 pt-1">
                    {wordCountStatus !== "known" && (
                      <p className="text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg px-2.5 py-1.5">
                        {selectedWordCountMeta.description} (You may optionally note current words written so far.)
                      </p>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">
                          Current Word Count {wordCountStatus !== "known" ? "(Optional)" : ""}
                        </label>
                        <input
                          type="number"
                          value={currentWordCount}
                          onChange={e => setCurrentWordCount(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                          placeholder="e.g. 25000"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 mb-1">
                          {wordCountStatus === "approximate"
                            ? "Approx. Target Word Count"
                            : wordCountStatus === "in_writing_unpredictable"
                            ? "Rough Target Word Count (If any)"
                            : "Target Finished Word Count"}
                        </label>
                        <input
                          type="number"
                          value={targetWordCount}
                          onChange={e => setTargetWordCount(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                          placeholder={wordCountStatus === "in_writing_unpredictable" ? "Leave empty if unpredictable" : "e.g. 60000"}
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 text-[11px] flex items-center gap-2">
                    <HelpCircle className="w-4 h-4 text-slate-400 shrink-0" />
                    <span>{selectedWordCountMeta?.description}</span>
                  </div>
                )}
              </div>

              {/* Publishing Platforms Desired (Multi-Select, Editable in Settings) */}
              <div>
                <div className="flex items-center justify-between mb-1.5 flex-wrap gap-2">
                  <div className="flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-sky-600" />
                    <label className="text-[11px] font-bold text-slate-700">
                      Publishing Platforms (Select Any Number)
                    </label>
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                      {publishingPlatforms.length} selected
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPublishingPlatforms([...publishingPlatformsList])}
                      className="text-[10px] font-bold text-indigo-600 hover:underline cursor-pointer"
                    >
                      Select All
                    </button>
                    {publishingPlatforms.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPublishingPlatforms([])}
                        className="text-[10px] font-semibold text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {publishingPlatformsList.map(plat => {
                    const isSelected = Array.isArray(publishingPlatforms) && publishingPlatforms.includes(plat);
                    return (
                      <button
                        key={plat}
                        type="button"
                        onClick={() => togglePublishingPlatform(plat)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                          isSelected
                            ? "bg-sky-600 text-white border-sky-600 shadow-xs"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        <span className="w-3.5 h-3.5 rounded flex items-center justify-center border text-[9px]">
                          {isSelected ? "✓" : ""}
                        </span>
                        <span>{plat}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Publishing Formats Desired (Multi-Select Chips) */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Publishing Formats Desired (Multi-Select Chips)
                </label>
                <div className="flex flex-wrap gap-2">
                  {publishingFormatsList.map(fmt => {
                    const isSelected = Array.isArray(publishingFormats) && publishingFormats.includes(fmt);
                    return (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => togglePublishingFormat(fmt)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                          isSelected
                            ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        <span className="w-3.5 h-3.5 rounded flex items-center justify-center border text-[9px]">
                          {isSelected ? "✓" : ""}
                        </span>
                        <span>{fmt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Services (Renamed from Publishing Services Selected, editable in Settings) */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-bold text-slate-700">
                    Services
                  </label>
                  <span className="text-[10px] font-semibold text-slate-500">
                    {servicesSelected.length} selected
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {servicesList.map(srv => {
                    const isChecked = Array.isArray(servicesSelected) && servicesSelected.includes(srv);
                    return (
                      <label
                        key={srv}
                        className={`p-2 rounded-xl border transition cursor-pointer flex items-center gap-2 select-none ${
                          isChecked
                            ? "bg-indigo-50/70 border-indigo-200 text-indigo-900"
                            : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleService(srv)}
                          className="w-3.5 h-3.5 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer"
                        />
                        <span className="font-semibold text-xs truncate">{srv}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 3: Deal Economics, Purchase Intent & Attribution */}
          <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-200/70 pb-2">
              <span className="w-5 h-5 rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center text-[10px]">
                3
              </span>
              <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                Deal Economics &amp; Attribution
              </h4>
            </div>

            {/* Target Deal Economics Status: Full Payment vs Payment Plan (+ TBD / N/A) */}
            <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Target Deal Economics Status</span>
                </label>
                <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentType("full");
                      setPaymentPlanTbd(false);
                      if (dealValue && Number(dealValue) > 0) {
                        setDepositRequirement(Number(dealValue));
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                      paymentType === "full"
                        ? "bg-emerald-600 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Full Payment
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentType("plan");
                      if (!upfrontTbd && !depositRequirement && Number(dealValue) > 0) {
                        setDepositRequirement(Math.round(Number(dealValue) * 0.5));
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                      paymentType === "plan"
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    Payment Plan
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentType("tbd");
                      setDealValue("");
                      setDepositRequirement("");
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                      paymentType === "tbd"
                        ? "bg-amber-600 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    TBD / In Discussion
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentType("na");
                      setDealValue("");
                      setDepositRequirement("");
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                      paymentType === "na"
                        ? "bg-slate-700 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    N/A
                  </button>
                </div>
              </div>

              {paymentType === "full" && (
                <div className="p-3 rounded-xl bg-emerald-50/40 border border-emerald-200/80 space-y-2.5 animate-in fade-in">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-[11px] font-bold text-emerald-900">
                      100% Full Upfront Payment
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !dealAmountTbd;
                        setDealAmountTbd(next);
                        if (next) {
                          setDealValue("");
                          setDepositRequirement("");
                        }
                      }}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer ${
                        dealAmountTbd
                          ? "bg-amber-600 text-white border-amber-600"
                          : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {dealAmountTbd ? "Amount: To Be Decided ✓" : "Mark Amount To Be Decided"}
                    </button>
                  </div>

                  {!dealAmountTbd && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Full Deal Amount (USD)
                      </label>
                      <div className="relative">
                        <span className="absolute left-3 top-2 text-slate-400 font-bold">$</span>
                        <input
                          type="number"
                          value={dealValue}
                          onChange={e => handleDealValueChange(e.target.value)}
                          className="w-full pl-7 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                          placeholder="e.g. 2400"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {paymentType === "plan" && (
                <div className="p-3.5 rounded-xl bg-indigo-50/40 border border-indigo-200/80 space-y-3 animate-in fade-in">
                  <div className="flex items-center justify-between flex-wrap gap-2 border-b border-indigo-200/60 pb-2">
                    <span className="text-[11px] font-extrabold text-indigo-950">
                      Payment Plan Breakdown
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !paymentPlanTbd;
                        setPaymentPlanTbd(next);
                        if (next) {
                          setDealAmountTbd(true);
                          setUpfrontTbd(true);
                          setTenureTbd(true);
                          setMilestonesTbd(true);
                          setDealValue("");
                          setDepositRequirement("");
                        } else {
                          setDealAmountTbd(false);
                          setUpfrontTbd(false);
                          setTenureTbd(false);
                          setMilestonesTbd(false);
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                        paymentPlanTbd
                          ? "bg-amber-600 text-white border-amber-600 shadow-2xs"
                          : "bg-white text-amber-800 border-amber-300 hover:bg-amber-50"
                      }`}
                    >
                      {paymentPlanTbd ? "All Plan Terms: To Be Decided ✓" : "Set Entire Plan to 'To Be Decided'"}
                    </button>
                  </div>

                  {paymentPlanTbd ? (
                    <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-medium">
                      All Payment Plan options (Total Amount, Upfront, Tenure, and Milestone Payments) are marked as <strong>To Be Decided</strong>.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Total Deal Value */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-slate-700">
                            Total Plan Value (USD)
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              const next = !dealAmountTbd;
                              setDealAmountTbd(next);
                              if (next) setDealValue("");
                            }}
                            className={`text-[10px] font-bold px-1.5 py-0.2 rounded border cursor-pointer ${
                              dealAmountTbd
                                ? "bg-amber-100 text-amber-800 border-amber-300"
                                : "bg-white text-slate-500 border-slate-200 hover:text-slate-800"
                            }`}
                          >
                            {dealAmountTbd ? "To Be Decided ✓" : "To Be Decided"}
                          </button>
                        </div>
                        {dealAmountTbd ? (
                          <div className="px-3 py-2 rounded-xl border border-dashed border-amber-300 bg-amber-50/70 text-[11px] font-bold text-amber-800">
                            To Be Decided
                          </div>
                        ) : (
                          <div className="relative">
                            <span className="absolute left-3 top-2 text-slate-400 font-bold">$</span>
                            <input
                              type="number"
                              value={dealValue}
                              onChange={e => handleDealValueChange(e.target.value)}
                              className="w-full pl-7 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                              placeholder="e.g. 3000"
                            />
                          </div>
                        )}
                      </div>

                      {/* Upfront Payment */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-slate-700">
                            Upfront Payment (USD)
                          </label>
                          <div className="flex items-center gap-1">
                            {!upfrontTbd && Number(dealValue) > 0 && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setDepositRequirement(Math.round(Number(dealValue) * 0.25))}
                                  className="text-[9px] font-bold px-1 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 cursor-pointer"
                                >
                                  25%
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDepositRequirement(Math.round(Number(dealValue) * 0.5))}
                                  className="text-[9px] font-bold px-1 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 cursor-pointer"
                                >
                                  50%
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                const next = !upfrontTbd;
                                setUpfrontTbd(next);
                                if (next) setDepositRequirement("");
                              }}
                              className={`text-[10px] font-bold px-1.5 py-0.2 rounded border cursor-pointer ${
                                upfrontTbd
                                  ? "bg-amber-100 text-amber-800 border-amber-300"
                                  : "bg-white text-slate-500 border-slate-200 hover:text-slate-800"
                              }`}
                            >
                              {upfrontTbd ? "To Be Decided ✓" : "To Be Decided"}
                            </button>
                          </div>
                        </div>
                        {upfrontTbd ? (
                          <div className="px-3 py-2 rounded-xl border border-dashed border-amber-300 bg-amber-50/70 text-[11px] font-bold text-amber-800">
                            To Be Decided
                          </div>
                        ) : (
                          <div className="relative">
                            <span className="absolute left-3 top-2 text-slate-400 font-bold">$</span>
                            <input
                              type="number"
                              value={depositRequirement}
                              onChange={e => setDepositRequirement(e.target.value)}
                              className="w-full pl-7 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono font-bold text-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                              placeholder="e.g. 1500"
                            />
                          </div>
                        )}
                      </div>

                      {/* Tenure */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-slate-700">
                            Plan Tenure / Duration
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              const next = !tenureTbd;
                              setTenureTbd(next);
                              if (next) setPaymentPlanTenure("");
                            }}
                            className={`text-[10px] font-bold px-1.5 py-0.2 rounded border cursor-pointer ${
                              tenureTbd
                                ? "bg-amber-100 text-amber-800 border-amber-300"
                                : "bg-white text-slate-500 border-slate-200 hover:text-slate-800"
                            }`}
                          >
                            {tenureTbd ? "To Be Decided ✓" : "To Be Decided"}
                          </button>
                        </div>
                        {tenureTbd ? (
                          <div className="px-3 py-2 rounded-xl border border-dashed border-amber-300 bg-amber-50/70 text-[11px] font-bold text-amber-800">
                            To Be Decided
                          </div>
                        ) : (
                          <input
                            type="text"
                            list="tenure-suggestions"
                            value={paymentPlanTenure}
                            onChange={e => setPaymentPlanTenure(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                            placeholder="e.g. 3 Months, 6 Weeks, Upon Completion"
                          />
                        )}
                        <datalist id="tenure-suggestions">
                          <option value="2 Months" />
                          <option value="3 Months" />
                          <option value="4 Months" />
                          <option value="6 Months" />
                          <option value="Milestone-Based (Flexible)" />
                        </datalist>
                      </div>

                      {/* Milestone Payment */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-slate-700">
                            Milestone Payment Schedule
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              const next = !milestonesTbd;
                              setMilestonesTbd(next);
                              if (next) setPaymentPlanMilestones("");
                            }}
                            className={`text-[10px] font-bold px-1.5 py-0.2 rounded border cursor-pointer ${
                              milestonesTbd
                                ? "bg-amber-100 text-amber-800 border-amber-300"
                                : "bg-white text-slate-500 border-slate-200 hover:text-slate-800"
                            }`}
                          >
                            {milestonesTbd ? "To Be Decided ✓" : "To Be Decided"}
                          </button>
                        </div>
                        {milestonesTbd ? (
                          <div className="px-3 py-2 rounded-xl border border-dashed border-amber-300 bg-amber-50/70 text-[11px] font-bold text-amber-800">
                            To Be Decided
                          </div>
                        ) : (
                          <input
                            type="text"
                            list="milestone-suggestions"
                            value={paymentPlanMilestones}
                            onChange={e => setPaymentPlanMilestones(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                            placeholder="e.g. 50% Upfront / 25% Draft / 25% Publish"
                          />
                        )}
                        <datalist id="milestone-suggestions">
                          <option value="50% Upfront / 50% on Completion" />
                          <option value="40% Upfront / 30% Draft Approval / 30% Final" />
                          <option value="3 Equal Monthly Installments" />
                          <option value="Monthly Recurring Payments" />
                        </datalist>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {(paymentType === "tbd" || paymentType === "na") && (
                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 text-[11px] flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>
                    {paymentType === "tbd"
                      ? "Deal pricing & payment structure have not been decided yet. Marked as TBD."
                      : "Financial deal value is not applicable for this prospect record."}
                  </span>
                </div>
              )}
            </div>

            {/* Purchase Intent Option (Configurable in Settings with optional Date & Note per option) */}
            <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                  <ShoppingCart className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Purchase Intent &amp; Timing</span>
                </span>
                {purchaseIntent && (
                  <button
                    type="button"
                    onClick={() => {
                      setPurchaseIntent("");
                      setExpectedPurchaseDate("");
                      setExpectedPurchaseNote("");
                    }}
                    className="text-[10px] font-bold text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    Clear Selection
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {purchaseIntentOptionsList.map((opt) => {
                  const isSelected = purchaseIntent === opt.label || purchaseIntent === opt.id;
                  const toneRing =
                    opt.tone === "emerald"
                      ? "bg-emerald-50/90 border-emerald-400 ring-2 ring-emerald-500/20"
                      : opt.tone === "amber"
                      ? "bg-amber-50/90 border-amber-400 ring-2 ring-amber-500/20"
                      : opt.tone === "rose"
                      ? "bg-rose-50/90 border-rose-400 ring-2 ring-rose-500/20"
                      : opt.tone === "indigo"
                      ? "bg-indigo-50/90 border-indigo-400 ring-2 ring-indigo-500/20"
                      : "bg-slate-100 border-slate-400 ring-2 ring-slate-400/20";
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPurchaseIntent(opt.label)}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-start justify-between gap-2 ${
                        isSelected
                          ? `${toneRing} shadow-xs`
                          : "bg-slate-50/70 border-slate-200 hover:bg-slate-100/70"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 leading-snug">
                          {opt.label}
                        </div>
                        {opt.description && (
                          <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-2">
                            {opt.description}
                          </p>
                        )}
                      </div>
                      <span
                        className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 mt-0.5 border ${
                          isSelected
                            ? "bg-slate-900 border-slate-900 text-white"
                            : "border-slate-300 bg-white"
                        }`}
                      >
                        {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Dynamic Date & Note Inputs triggered by selected Purchase Intent setting */}
              {selectedIntentOption && (selectedIntentOption.requiresDate || selectedIntentOption.requiresNote) && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 animate-in fade-in">
                  {selectedIntentOption.requiresDate && (
                    <div>
                      <div className="flex items-center justify-between flex-wrap gap-1 mb-1">
                        <label className="text-[10px] font-bold text-slate-700 flex items-center gap-1">
                          <CalendarDays className="w-3 h-3 text-indigo-600" />
                          <span>{selectedIntentOption.dateLabel || "Target Date"}</span>
                        </label>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setQuickPurchaseDays(7)}
                            className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[10px] font-bold cursor-pointer"
                          >
                            +1 Wk
                          </button>
                          <button
                            type="button"
                            onClick={() => setQuickPurchaseDays(14)}
                            className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[10px] font-bold cursor-pointer"
                          >
                            +2 Wks
                          </button>
                          <button
                            type="button"
                            onClick={setQuickPurchaseNextMonth}
                            className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[10px] font-bold cursor-pointer"
                          >
                            Next Month
                          </button>
                          {expectedPurchaseDate && (
                            <button
                              type="button"
                              onClick={() => setExpectedPurchaseDate("")}
                              className="px-1.5 py-0.5 rounded text-rose-600 hover:bg-rose-50 text-[10px] font-bold cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="date"
                        value={expectedPurchaseDate}
                        onChange={(e) => setExpectedPurchaseDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                      />
                    </div>
                  )}

                  {selectedIntentOption.requiresNote && (
                    <div>
                      <label className="block text-[10px] font-bold text-slate-700 mb-1">
                        {selectedIntentOption.noteLabel || "Reason / Context Note"}
                      </label>
                      <input
                        type="text"
                        placeholder={selectedIntentOption.notePlaceholder || "Enter reason or timeline details..."}
                        value={expectedPurchaseNote}
                        onChange={(e) => setExpectedPurchaseNote(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Preserve legacy date/note visibility if lead has saved date/note even before intent option matches */}
              {!selectedIntentOption && (expectedPurchaseDate || expectedPurchaseNote) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">Saved Target Date</label>
                    <input
                      type="date"
                      value={expectedPurchaseDate}
                      onChange={(e) => setExpectedPurchaseDate(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">Saved Context Note</label>
                    <input
                      type="text"
                      value={expectedPurchaseNote}
                      onChange={(e) => setExpectedPurchaseNote(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {/* Target Brand */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Target Publishing Brand *
                </label>
                <select
                  value={targetBrand}
                  onChange={e => setTargetBrand(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                >
                  {availableBrandNames.map(b => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              {/* Assigned Closer & Persona */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Assigned Closer &amp; Persona
                </label>
                <select
                  value={assignedPersona}
                  onChange={e => setAssignedPersona(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                >
                  {currentUser && (
                    <option value={currentUserPersona}>
                      {currentUser.realFullName} {currentUser.westernPersonaName && currentUser.westernPersonaName !== currentUser.realFullName ? `(${currentUser.westernPersonaName})` : ""} — (You / Current Account)
                    </option>
                  )}
                  {availableUsers
                    .filter(u => u && u.id && u.id !== currentUser?.id)
                    .map(u => {
                      const cleanAlias =
                        u.westernPersonaName && u.westernPersonaName !== "Pending Assignment"
                          ? u.westernPersonaName
                          : "";
                      const persona = cleanAlias || u.realFullName || "Closer";
                      const roleLabel = u.role === "owner" ? "Owner" : u.role === "sales_lead" ? "Sales Lead" : "Closer";
                      return (
                        <option key={u.id} value={persona}>
                          {u.realFullName || "Team Member"} {cleanAlias && cleanAlias !== u.realFullName ? `(${cleanAlias})` : ""} ({roleLabel})
                        </option>
                      );
                    })}
                </select>
              </div>

              {/* Lead Source */}
              <div className="md:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Inbound Acquisition Lead Source
                </label>
                <select
                  value={leadSource}
                  onChange={e => setLeadSource(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                >
                  {leadSource && !LEAD_SOURCES.includes(leadSource as any) && (
                    <option value={leadSource}>{leadSource}</option>
                  )}
                  {LEAD_SOURCES.map(src => (
                    <option key={src} value={src}>
                      {src}
                    </option>
                  ))}
                </select>
              </div>

              {/* Ownership & Routing Destination (New Lead Intake only) */}
              {!existing && (
              <div className="md:col-span-2 pt-2 border-t border-slate-200/60">
                <label className="block text-[11px] font-extrabold text-slate-800 mb-2">
                  Ownership &amp; Lead Assignment *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div
                    onClick={() => setRoutingDestination("myself")}
                    className={`p-3.5 rounded-2xl border transition cursor-pointer flex items-start gap-3 ${
                      routingDestination === "myself"
                        ? "bg-indigo-50/80 border-indigo-400 ring-2 ring-indigo-500/20 shadow-xs"
                        : "bg-white border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0 mt-0.5">
                      <UserCheck className="w-4 h-4" />
                    </div>
                    <div>
                      <strong className="text-xs font-bold text-slate-900 block">
                        Assign to Closer Pipeline
                      </strong>
                    </div>
                  </div>

                  <div
                    onClick={() => setRoutingDestination("general_pool")}
                    className={`p-3.5 rounded-2xl border transition cursor-pointer flex items-start gap-3 ${
                      routingDestination === "general_pool"
                        ? "bg-sky-50/80 border-sky-400 ring-2 ring-sky-500/20 shadow-xs"
                        : "bg-white border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="w-8 h-8 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0 mt-0.5">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                    <div>
                      <strong className="text-xs font-bold text-slate-900 block">
                        Add to Shared Lead Pool
                      </strong>
                    </div>
                  </div>
                </div>
              </div>
              )}
            </div>
          </div>

          {/* SECTION 4: Qualification & Pipeline Status */}
          <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-200/70 pb-2">
              <span className="w-5 h-5 rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center text-[10px]">
                4
              </span>
              <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                Qualification &amp; Pipeline Status
              </h4>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1.5">
                  Current Pipeline Stage
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {pipelineStagesList.map(stg => {
                    const isSelected = pipelineStage === stg.id;
                    return (
                      <button
                        key={stg.id}
                        type="button"
                        onClick={() => setPipelineStage(stg.id)}
                        className={`p-2 rounded-xl font-bold text-xs transition cursor-pointer border text-center ${
                          isSelected
                            ? `${stg.color || "bg-indigo-50 text-indigo-700 border-indigo-200"} ring-2 ring-indigo-500/20 font-extrabold shadow-xs`
                            : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        {stg.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Key Hurdle / 1-Sentence Closer Note
                </label>
                <textarea
                  rows={2}
                  value={keyHurdleNote}
                  onChange={e => setKeyHurdleNote(e.target.value)}
                  placeholder="e.g. Lead is reviewing proposal packages with business partner; wants hardcover + paperback bundle"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 leading-relaxed"
                />
              </div>

              <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">
                    Auto-Set 48-Hour Activity Timer SLA
                  </span>
                  <strong className="text-xs text-amber-950 truncate block">
                    {followupSlaDeadline}
                  </strong>
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 5: Conversation History & Prior Chat Transcript */}
          <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200/70 pb-2">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center text-[10px]">
                  5
                </span>
                <h4 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                  Conversation History &amp; Prior Chat Transcript
                </h4>
              </div>
              {chatTranscript ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  <span>Live Chat Synced</span>
                </span>
              ) : (
                <span className="text-[10px] text-slate-400 font-medium">
                  Manual Paste / External Logs
                </span>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                Chat Logs / Pasted Conversation Transcript
              </label>
              <textarea
                rows={4}
                value={chatHistory}
                onChange={e => setChatHistory(e.target.value)}
                placeholder="Paste chat history, inbound messages, or prior prospect conversation logs here..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 leading-relaxed"
              />
            </div>
          </div>

          {/* Modal Footer Actions */}
          <div className="pt-2 flex items-center justify-between border-t border-slate-200">
            <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
              {!existing && (
                <>
                  <span>Destination:</span>
                  <strong className="font-semibold text-slate-800">
                    {routingDestination === "myself" ? "Closer Follow-up Pipeline" : "Shared Lead Pool"}
                  </strong>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold text-xs shadow-md shadow-indigo-500/20 transition flex items-center gap-1.5 cursor-pointer"
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
                <span>
                  {isSubmitting
                    ? "Saving Lead..."
                    : existing
                    ? "Save Lead Changes"
                    : "Save Lead & Send to Follow-up"}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
    </Portal>
  );
}
