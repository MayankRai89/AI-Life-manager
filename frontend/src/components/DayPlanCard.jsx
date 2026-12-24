import React, { useState, useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  fetchAIDayPlan,
  submitPlanFeedback,
  decideDayPlan,
} from "../redux/slices/aiSlice";
import { addTask } from "../redux/slices/taskSlice";
import {
  Sparkles,
  RefreshCw,
  Clock,
  Info,
  ChevronDown,
  ChevronUp,
  SunMedium,
  CheckCircle2,
  Calendar,
  Heart,
  Zap,
  ArrowRight,
  Footprints,
  Wind,
  Coffee,
  Check,
  Plus,
  ThumbsUp,
  ThumbsDown,
  AlertCircle,
} from "lucide-react";
import { Button } from "./ui/Button";
import { Badge } from "./ui/Badge";
import { cn } from "../lib/utils";

const ROTATING_LOADING_MESSAGES = [
  "Thinking about your day...",
  "Looking at what matters most...",
  "Matching your tasks to your current energy...",
  "Carving out breathing room for you...",
  "Bringing balance to your schedule...",
];

/**
 * Strips raw markdown syntax characters (*, **, ###, etc.)
 */
function cleanText(str) {
  if (!str) return "";
  return str
    .replace(/^["']|["']$/g, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/^###\s*/gm, "")
    .replace(/^[*-]\s*/gm, "")
    .trim();
}

/**
 * Parses raw AI markdown text or structured JSON into a clean, human-readable plan.
 * Handles unstructured dumps like:
 * "Hello Mayank! ... ### 1. Top 3 Focus Tasks ... ### 2. Wellness Activities ... ### 3. Motivational Insight ..."
 */
export function parseDayPlan(rawPlan, tasks = []) {
  if (!rawPlan) {
    return {
      summary: "Here is a gentle plan tailored to your energy today.",
      focusTasks: [],
      wellnessActivities: [],
      notes: null,
      forwardLooking: null,
    };
  }

  // If already structured with focusTasks/wellnessActivities
  if (
    rawPlan.focusTasks &&
    Array.isArray(rawPlan.focusTasks) &&
    rawPlan.focusTasks.length > 0
  ) {
    return {
      summary: cleanText(rawPlan.summary),
      focusTasks: rawPlan.focusTasks,
      wellnessActivities: rawPlan.wellnessActivities || [],
      notes: cleanText(rawPlan.notes),
      forwardLooking: null,
    };
  }

  const textToParse =
    typeof rawPlan === "string"
      ? rawPlan
      : rawPlan.summary || rawPlan.suggestion || "";

  // Check if text has sections like "### 1.", "Top 3 Focus Tasks", "Wellness Activities"
  const hasMarkdownSections =
    textToParse.includes("### 1.") ||
    textToParse.includes("Top 3 Focus Tasks") ||
    textToParse.includes("Wellness Activities") ||
    textToParse.includes("Motivational Insight");

  if (!hasMarkdownSections) {
    // Standard structured or short text
    let resolvedTasks = [];
    if (Array.isArray(rawPlan.orderedTaskIds) && rawPlan.orderedTaskIds.length > 0) {
      resolvedTasks = rawPlan.orderedTaskIds
        .map((taskId, idx) => {
          const found = tasks.find((t) => t._id === taskId);
          return found
            ? {
                title: found.title,
                action: found.description || "",
                reason: found.aiReason || "Fits your current headspace.",
                timeSlot: found.dueTime || `Step ${idx + 1}`,
              }
            : null;
        })
        .filter(Boolean);
    } else if (Array.isArray(rawPlan.suggestedOrder) && rawPlan.suggestedOrder.length > 0) {
      resolvedTasks = rawPlan.suggestedOrder.map((item, idx) => ({
        title: item.title,
        action: item.description || "",
        reason: item.reason || "",
        timeSlot: item.timeSlot || `Step ${idx + 1}`,
      }));
    }

    return {
      summary: cleanText(textToParse),
      focusTasks:
        resolvedTasks.length > 0
          ? resolvedTasks
          : Array.isArray(rawPlan.focusTasks) && rawPlan.focusTasks.length > 0
          ? rawPlan.focusTasks
          : [],
      wellnessActivities: rawPlan.wellnessActivities || [],
      notes: cleanText(rawPlan.notes || rawPlan.moodAssessment),
      forwardLooking: null,
    };
  }

  // 1. Extract Summary (everything before the tasks header)
  const taskHeaderMatch = textToParse.match(
    /(?:###\s*\d*\.?\s*)?(?:Top\s*\d*\s*Focus Tasks[^\n]*)/i
  );
  let summary;
  let tasksBlock = "";
  let wellnessBlock = "";
  let notesBlock = "";

  if (taskHeaderMatch) {
    summary = textToParse.substring(0, taskHeaderMatch.index).trim();
    // remove boilerplate intro lines like "Here is your plan for the day:"
    summary = summary
      .replace(/Here is your (?:optimized )?plan for the day:?/i, "")
      .trim();
  } else {
    summary = textToParse;
  }

  // 2. Extract Tasks Section & Wellness Section
  const wellnessHeaderMatch = textToParse.match(
    /(?:###\s*\d*\.?\s*)?(?:Wellness Activities[^\n]*)/i
  );
  const motivationalHeaderMatch = textToParse.match(
    /(?:###\s*\d*\.?\s*)?(?:Motivational Insight[^\n]*)/i
  );

  if (taskHeaderMatch && wellnessHeaderMatch) {
    tasksBlock = textToParse.substring(
      taskHeaderMatch.index + taskHeaderMatch[0].length,
      wellnessHeaderMatch.index
    ).trim();
  }

  if (wellnessHeaderMatch) {
    const endWellness = motivationalHeaderMatch
      ? motivationalHeaderMatch.index
      : textToParse.length;
    wellnessBlock = textToParse.substring(
      wellnessHeaderMatch.index + wellnessHeaderMatch[0].length,
      endWellness
    ).trim();
  }

  if (motivationalHeaderMatch) {
    notesBlock = textToParse.substring(
      motivationalHeaderMatch.index + motivationalHeaderMatch[0].length
    ).trim();
  }

  // Parse Focus Tasks from block
  const focusTasks = [];
  // Pattern: * **Task 1: Title:** Action. *Why:* Reason.
  const taskRegex =
    /(?:\*|\d+\.)\s*\*\*Task\s*\d*:\s*([^*]+)\*\*:?\s*([^*]+?)(?:\*Why:\*|\*Why\*:?|Why:?)\s*([^\n*]+)/gi;
  let match;
  while ((match = taskRegex.exec(tasksBlock)) !== null) {
    focusTasks.push({
      title: cleanText(match[1]),
      action: cleanText(match[2]),
      reason: cleanText(match[3]),
      timeSlot: `Focus Step ${focusTasks.length + 1}`,
    });
  }

  // Fallback task pattern: * **Item:** ...
  if (focusTasks.length === 0 && tasksBlock) {
    const fallbackRegex = /(?:\*|\d+\.)\s*\*\*([^*]+)\*\*:?\s*([^\n*]+)/gi;
    let fb;
    while ((fb = fallbackRegex.exec(tasksBlock)) !== null) {
      const parts = fb[2].split(/\*?Why:?\*?/i);
      focusTasks.push({
        title: cleanText(fb[1]).replace(/^Task\s*\d*:\s*/i, ""),
        action: cleanText(parts[0]),
        reason: parts[1] ? cleanText(parts[1]) : "Aligned with current energy.",
        timeSlot: `Focus Step ${focusTasks.length + 1}`,
      });
    }
  }

  // Parse Wellness Activities from block
  const wellnessActivities = [];
  const wellnessRegex = /(?:\*|\d+\.)\s*\*\*([^*]+)\*\*:?\s*([^\n*]+)/gi;
  let wMatch;
  while ((wMatch = wellnessRegex.exec(wellnessBlock)) !== null) {
    const title = cleanText(wMatch[1]);
    const desc = cleanText(wMatch[2]);
    let type = "rest";
    if (/walk|movement|stretch|exercise/i.test(title + desc)) type = "move";
    if (/water|hydrate|drink/i.test(title + desc)) type = "hydrate";
    if (/breathe|meditation|calm/i.test(title + desc)) type = "rest";

    wellnessActivities.push({
      title,
      description: desc,
      type,
    });
  }

  // Separate motivational insight and forward-looking statement if present
  let forwardLooking = null;
  let generalNotes = notesBlock;
  const forwardMatch = notesBlock.match(
    /\*\*Forward-looking statement:\*\*\s*([^\n]+(?:\n[^\n]+)?)/i
  );
  if (forwardMatch) {
    forwardLooking = cleanText(forwardMatch[1]);
    generalNotes = notesBlock.substring(0, forwardMatch.index).trim();
  }

  return {
    summary: cleanText(summary),
    focusTasks,
    wellnessActivities,
    notes: cleanText(generalNotes),
    forwardLooking,
  };
}

/**
 * Thoughtful loading skeleton with rotating messages
 */
function DayPlanSkeleton() {
  const [msgIndex, setMsgIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setMsgIndex((prev) => (prev + 1) % ROTATING_LOADING_MESSAGES.length);
    }, 1800);
    return () => clearInterval(timer);
  }, []);

  return (
    <div
      aria-live="polite"
      className="relative overflow-hidden rounded-3xl border border-teal-200/70 bg-gradient-to-br from-white via-teal-50/20 to-cyan-50/20 p-7 shadow-sm"
    >
      <div className="absolute inset-0 shimmer-bg pointer-events-none opacity-40" />

      {/* Header Skeleton */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-100 text-teal-600 animate-pulse">
            <SunMedium className="h-6 w-6" />
          </div>
          <div className="space-y-2">
            <div className="h-4 w-44 rounded-md bg-slate-200 animate-pulse" />
            <div className="h-3 w-32 rounded-md bg-slate-100 animate-pulse" />
          </div>
        </div>
        <div className="h-8 w-24 rounded-xl bg-slate-100 animate-pulse" />
      </div>

      {/* Rotating Friendly Thinking Message */}
      <div className="my-6 rounded-2xl bg-white/80 p-5 border border-teal-100/80 shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="relative flex h-3 w-3">
            <span className="absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75 animate-ping" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-teal-600" />
          </div>
          <p className="text-sm font-medium text-teal-900 transition-all duration-300">
            {ROTATING_LOADING_MESSAGES[msgIndex]}
          </p>
        </div>
        <div className="mt-4 space-y-2.5">
          <div className="h-3.5 w-full rounded bg-slate-200/80 animate-pulse" />
          <div className="h-3.5 w-5/6 rounded bg-slate-200/70 animate-pulse" />
          <div className="h-3.5 w-3/4 rounded bg-slate-200/60 animate-pulse" />
        </div>
      </div>

      {/* Suggested Flow Skeleton blocks */}
      <div className="space-y-3 pt-2">
        <div className="h-3.5 w-36 rounded bg-slate-200 animate-pulse" />
        <div className="grid gap-2.5">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="flex items-center gap-3 rounded-2xl border border-slate-100 bg-white/60 p-3.5"
            >
              <div className="h-7 w-7 rounded-xl bg-slate-100 animate-pulse" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-48 rounded bg-slate-200 animate-pulse" />
                <div className="h-2.5 w-32 rounded bg-slate-100 animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * DayPlanCard Component
 *
 * Displays AI Day Plan results in a human-friendly format:
 * - Friendly summary message from a thoughtful friend
 * - Clean structured task focus sequence
 * - Mindful wellness activity moments
 * - Expandable "Why this plan?" drawer showing cognitive insights & forward-looking notes
 */
export function DayPlanCard({
  plan: propPlan,
  isLoading: propIsLoading,
  onRefresh: propOnRefresh,
  className = "",
}) {
  const dispatch = useDispatch();
  const reduxAI = useSelector((state) => state?.ai) || {};
  const { currentMood } = useSelector((state) => state?.mood) || {};
  const { tasks } = useSelector((state) => state?.tasks) || { tasks: [] };

  const [isWhyExpanded, setIsWhyExpanded] = useState(false);
  const [savingTask, setSavingTask] = useState({});
  const [saveSuccessMsg, setSaveSuccessMsg] = useState("");

  const activePlan = propPlan || reduxAI.dayPlan || null;
  const isLoading =
    propIsLoading !== undefined ? propIsLoading : reduxAI.loadingPlan;

  const planId = activePlan?._id || activePlan?.plan?._id || activePlan?.id;
  const initialFeedback = activePlan?.feedback || activePlan?.plan?.feedback;

  const [selectedRating, setSelectedRating] = useState(initialFeedback?.rating || null);
  const [reasonInput, setReasonInput] = useState(initialFeedback?.reason || "");
  const [showReasonInput, setShowReasonInput] = useState(false);
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(!!initialFeedback?.rating);

  useEffect(() => {
    if (initialFeedback?.rating) {
      setSelectedRating(initialFeedback.rating);
      setReasonInput(initialFeedback.reason || "");
      setFeedbackSubmitted(true);
      setShowReasonInput(false);
    } else {
      setSelectedRating(null);
      setReasonInput("");
      setFeedbackSubmitted(false);
      setShowReasonInput(false);
    }
  }, [initialFeedback?.rating, initialFeedback?.reason, planId]);

  const handleRate = async (rating) => {
    if (rating === "down") {
      setSelectedRating("down");
      setShowReasonInput(true);
      return;
    }

    setSelectedRating("up");
    setShowReasonInput(false);
    setIsSubmittingFeedback(true);
    try {
      if (planId) {
        await dispatch(submitPlanFeedback({ planId, rating: "up", reason: "" })).unwrap();
        setFeedbackSubmitted(true);
      }
    } catch (err) {
      console.error("Failed to submit feedback:", err);
      setSelectedRating(null);
      setSaveSuccessMsg("Could not save feedback right now. Please try again.");
      setTimeout(() => setSaveSuccessMsg(""), 3500);
    } finally {
      setIsSubmittingFeedback(false);
    }
  };

  const handleDownSubmit = async (e) => {
    if (e) e.preventDefault();
    setIsSubmittingFeedback(true);
    try {
      if (planId) {
        await dispatch(
          submitPlanFeedback({
            planId,
            rating: "down",
            reason: reasonInput.trim(),
          })
        ).unwrap();
        setFeedbackSubmitted(true);
        setShowReasonInput(false);
      }
    } catch (err) {
      console.error("Failed to submit down feedback:", err);
      setSaveSuccessMsg("Could not save feedback right now. Please try again.");
      setTimeout(() => setSaveSuccessMsg(""), 3500);
    } finally {
      setIsSubmittingFeedback(false);
    }
  };

  const handleRefresh = () => {
    if (propOnRefresh) {
      propOnRefresh();
    } else {
      dispatch(fetchAIDayPlan(true));
    }
  };

  const handlePlanDecision = async (action) => {
    if (!planId) return;
    try {
      await dispatch(decideDayPlan({ planId, action })).unwrap();
      setSaveSuccessMsg(
        action === "accept"
          ? "Plan accepted! Have a calm, focused day."
          : "Plan marked as rejected. Refresh anytime for a new suggestion."
      );
      setTimeout(() => setSaveSuccessMsg(""), 3500);
    } catch (err) {
      setSaveSuccessMsg(typeof err === "string" ? err : "Could not update plan status.");
      setTimeout(() => setSaveSuccessMsg(""), 3500);
    }
  };

  const isTaskSaved = (title) => {
    if (!title || !tasks) return false;
    return tasks.some(
      (t) => t.title?.toLowerCase().trim() === title.toLowerCase().trim()
    );
  };

  const handleSaveToTasks = async (taskItem) => {
    setSavingTask((prev) => ({ ...prev, [taskItem.title]: true }));
    try {
      const payload = {
        title: taskItem.title.trim(),
        description: taskItem.action
          ? `${taskItem.action}${taskItem.reason ? `\n\nAI Insight: ${taskItem.reason}` : ""}`
          : taskItem.reason || "Generated for current mood state",
        category: "work",
        priority: "medium",
        dueDate: new Date().toISOString().split("T")[0],
        dueTime: taskItem.timeSlot?.toLowerCase().includes("morning")
          ? "10:00"
          : taskItem.timeSlot?.toLowerCase().includes("afternoon")
          ? "14:00"
          : "17:00",
        estimatedDuration: 30,
        aiMetadata: {
          isAiSuggested: true,
          aiSuggestionReason:
            taskItem.reason || `Generated for ${currentMood?.mood || "current"} mood`,
          energyFit: "medium_energy",
          moodCheckInTime: currentMood?.checkInTime || new Date().toISOString(),
          moodSnapshot: currentMood?.mood || "calm",
        },
        tags: ["ai_suggested", currentMood?.mood || "mood_plan"],
      };

      await dispatch(addTask(payload)).unwrap();
      setSaveSuccessMsg(`Added "${taskItem.title}" to Action Items!`);
      setTimeout(() => setSaveSuccessMsg(""), 3500);
    } catch (err) {
      console.error("Failed to save AI task:", err);
    } finally {
      setSavingTask((prev) => ({ ...prev, [taskItem.title]: false }));
    }
  };

  const handleSaveAllToTasks = async (focusTasks) => {
    const unsaved = (focusTasks || []).filter((t) => !isTaskSaved(t.title));
    if (!unsaved.length) {
      setSaveSuccessMsg("All focus tasks are already saved in your Action Items!");
      setTimeout(() => setSaveSuccessMsg(""), 3000);
      return;
    }

    setSaveSuccessMsg(`Saving ${unsaved.length} tasks to Action Items...`);
    for (const taskItem of unsaved) {
      await handleSaveToTasks(taskItem);
    }
    setSaveSuccessMsg(`Saved ${unsaved.length} AI mood tasks to your Action Items database!`);
    setTimeout(() => setSaveSuccessMsg(""), 4000);
  };

  const handleSaveWellnessAsTask = async (act) => {
    setSavingTask((prev) => ({ ...prev, [act.title]: true }));
    try {
      const payload = {
        title: act.title.trim(),
        description: act.description || "Mindful wellness moment",
        category: "health",
        priority: "low",
        dueDate: new Date().toISOString().split("T")[0],
        dueTime: "15:00",
        estimatedDuration: 15,
        aiMetadata: {
          isAiSuggested: true,
          aiSuggestionReason: `Wellness moment for ${currentMood?.mood || "current"} mood`,
          energyFit: "low_energy",
          moodCheckInTime: currentMood?.checkInTime || new Date().toISOString(),
          moodSnapshot: currentMood?.mood || "calm",
        },
        tags: ["wellness", "ai_suggested", currentMood?.mood || "mood_plan"],
      };

      await dispatch(addTask(payload)).unwrap();
      setSaveSuccessMsg(`Added wellness task "${act.title}" to Action Items!`);
      setTimeout(() => setSaveSuccessMsg(""), 3500);
    } catch (err) {
      console.error("Failed to save wellness task:", err);
    } finally {
      setSavingTask((prev) => ({ ...prev, [act.title]: false }));
    }
  };

  if (isLoading) {
    return <DayPlanSkeleton />;
  }

  // Friendly error fallback with "Try again" button
  if (reduxAI.planError && !activePlan?.summary) {
    return (
      <div className="rounded-3xl border border-rose-200/80 bg-gradient-to-b from-white to-rose-50/20 p-8 text-center space-y-4 shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 border border-rose-200/60">
          <AlertCircle className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <h3 className="text-base font-bold text-slate-800">
            Couldn't load today's plan
          </h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            {typeof reduxAI.planError === "string" && !reduxAI.planError.includes("object")
              ? reduxAI.planError
              : "Our AI assistant had trouble preparing your daily rhythm. Please try again in a moment."}
          </p>
        </div>
        <Button
          type="button"
          onClick={handleRefresh}
          className="gap-2 text-xs"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Try again</span>
        </Button>
      </div>
    );
  }

  // Empty state before first mood check-in generates a plan
  if (!activePlan || !activePlan.summary) {
    return (
      <div className="rounded-3xl border border-dashed border-teal-200/80 bg-gradient-to-b from-white to-teal-50/20 p-8 text-center space-y-4 shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-600 border border-teal-100">
          <SunMedium className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <h3 className="text-base font-bold text-slate-800">
            Your gentle day plan awaits
          </h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Check in with your mood above and we'll craft a calm, energy-matched schedule tailored to today's headspace.
          </p>
        </div>
        {currentMood && (
          <Button type="button" onClick={handleRefresh} className="gap-2 text-xs">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Generate My Day Plan</span>
          </Button>
        )}
      </div>
    );
  }

  // Parse content into clean, structured human-readable sections
  const parsed = parseDayPlan(activePlan, tasks);

  return (
    <div
      role="region"
      aria-label="Today's AI Day Plan"
      className={cn(
        "relative rounded-3xl border border-slate-200/90 bg-gradient-to-b from-white via-slate-50/30 to-teal-50/15 p-6 sm:p-7 shadow-sm transition-all duration-300 hover:border-slate-300",
        className
      )}
    >
      {/* Save Success Banner */}
      {saveSuccessMsg && (
        <div className="mb-4 rounded-2xl bg-teal-600 text-white px-4 py-3 text-xs font-semibold flex items-center justify-between shadow-sm animate-in fade-in duration-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-200" />
            <span>{saveSuccessMsg}</span>
          </div>
          <span className="text-[11px] text-teal-100 font-medium">
            Synced to Action Items
          </span>
        </div>
      )}

      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-tr from-teal-500 via-teal-600 to-cyan-500 text-white shadow-xs">
            <SunMedium className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-800 flex items-center gap-2">
              Today's Gentle Plan
              <span className="inline-flex items-center rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800 border border-teal-200/60">
                Paced for you
              </span>
            </h2>
            <p className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
              <span>Thoughtfully arranged around your mental headspace &amp; energy</span>
              {activePlan.meta?.providerUsed && (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  {activePlan.meta.providerUsed}
                </span>
              )}
              {activePlan.meta?.cooldown && (
                <span className="text-[10px] font-medium text-amber-700">
                  · Cooldown active ({activePlan.meta.cooldownRemainingSeconds}s)
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {currentMood && (
            <Badge
              variant="default"
              className="capitalize text-xs font-semibold py-1 px-3 bg-teal-50 text-teal-800 border-teal-200 flex items-center gap-1.5"
            >
              <span>Rhythm: {currentMood.mood}</span>
              {(currentMood.time || currentMood.checkInTime) && (
                <span className="text-teal-600 font-normal opacity-90 flex items-center gap-1 border-l border-teal-200/80 pl-1.5 ml-0.5 text-[11px]">
                  <Clock className="h-3 w-3 text-teal-600" />
                  {currentMood.time ||
                    new Date(currentMood.checkInTime).toLocaleTimeString([], {
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                </span>
              )}
            </Badge>
          )}

          <Button
            variant="ghost"
            size="sm"
            onClick={handleRefresh}
            isLoading={isLoading}
            className="h-8 gap-1.5 text-xs text-slate-500 hover:text-teal-700 hover:bg-teal-50/80 cursor-pointer"
            title="Recalculate plan with latest mood"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Refresh plan</span>
          </Button>
        </div>
      </div>

      {/* Main Day Plan Summary (Thoughtful Friend Voice & Larger Text) */}
      <div className="py-5">
        <div className="relative rounded-2xl bg-white/95 p-5 sm:p-6 border border-teal-100/90 shadow-2xs">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-2.5 min-w-0">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-teal-700">
                <Sparkles className="h-3.5 w-3.5 text-teal-600" />
                A thought for your day
              </span>
              <p className="text-base sm:text-lg font-medium text-slate-800 leading-relaxed break-words">
                {parsed.summary}
              </p>
            </div>

            {/* Lightweight "Why?" Affordance */}
            <button
              type="button"
              onClick={() => setIsWhyExpanded((prev) => !prev)}
              aria-expanded={isWhyExpanded}
              aria-label="Why this plan?"
              className={cn(
                "inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium transition cursor-pointer select-none shrink-0",
                isWhyExpanded
                  ? "bg-teal-100 text-teal-800 shadow-2xs"
                  : "bg-slate-100/80 text-slate-600 hover:bg-teal-50 hover:text-teal-700"
              )}
            >
              <Info className="h-3.5 w-3.5 text-teal-600" />
              <span>why?</span>
              {isWhyExpanded ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          </div>

          {/* Expandable "Why" Reasoning & Motivational Insight Drawer */}
          {isWhyExpanded && (
            <div className="mt-4 rounded-xl border border-teal-200/80 bg-gradient-to-br from-teal-50/90 via-cyan-50/60 to-white p-4.5 text-xs text-slate-700 animate-in fade-in slide-in-from-top-1 duration-200">
              <div className="flex items-start gap-3">
                <Sparkles className="h-4 w-4 text-teal-600 mt-0.5 shrink-0" />
                <div className="space-y-2.5 min-w-0 flex-1">
                  <h4 className="font-bold text-teal-950 text-xs flex items-center gap-1.5">
                    <span>Why this schedule works for you:</span>
                  </h4>

                  {parsed.notes && (
                    <p className="text-slate-600 leading-relaxed">
                      {parsed.notes}
                    </p>
                  )}

                  {parsed.forwardLooking && (
                    <div className="rounded-lg bg-teal-100/60 p-2.5 border border-teal-200/60 text-teal-900 leading-relaxed font-medium">
                      <span className="font-bold block text-[11px] uppercase tracking-wider text-teal-800 mb-0.5">
                        Looking ahead:
                      </span>
                      {parsed.forwardLooking}
                    </div>
                  )}

                  {activePlan.wellnessTip && (
                    <p className="pt-0.5 text-[11px] font-medium text-teal-800 flex items-center gap-1.5">
                      <span>🌿 Pro-tip:</span>
                      <span>{activePlan.wellnessTip}</span>
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Suggested Focus Tasks Sequence */}
      <div className="space-y-3 pt-1">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              Top Focus Tasks for Today
            </h4>
            <span className="text-[11px] text-slate-400 font-medium hidden sm:inline">
              Take one at a time
            </span>
          </div>

          {parsed.focusTasks && parsed.focusTasks.length > 0 && (
            <button
              type="button"
              onClick={() => handleSaveAllToTasks(parsed.focusTasks)}
              className="text-[11px] font-semibold text-teal-700 hover:text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200/80 px-2.5 py-1 rounded-xl transition flex items-center gap-1 cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              Save All to Action Items
            </button>
          )}
        </div>

        {parsed.focusTasks && parsed.focusTasks.length > 0 ? (
          <div className="space-y-2.5">
            {parsed.focusTasks.map((taskItem, idx) => {
              const isSaved = isTaskSaved(taskItem.title);
              const isSaving = savingTask[taskItem.title];

              return (
                <div
                  key={taskItem.title + idx}
                  className="group relative flex flex-col sm:flex-row sm:items-start justify-between gap-3.5 rounded-2xl border border-slate-200/80 bg-white/90 p-4 transition-all duration-200 hover:border-teal-200 hover:bg-white hover:shadow-xs"
                >
                  <div className="flex items-start gap-3.5 flex-1 min-w-0">
                    {/* Step indicator */}
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-teal-50 font-bold text-xs text-teal-700 border border-teal-200/60">
                      {idx + 1}
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <h5 className="text-sm font-bold text-slate-800 break-words">
                          {taskItem.title}
                        </h5>
                        {taskItem.timeSlot && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                            <Clock className="h-2.5 w-2.5 text-slate-400" />
                            {taskItem.timeSlot}
                          </span>
                        )}
                      </div>

                      {taskItem.action && (
                        <p className="text-xs text-slate-600 leading-relaxed font-normal">
                          {taskItem.action}
                        </p>
                      )}

                      {taskItem.reason && (
                        <div className="pt-1 flex items-center gap-1.5 text-[11px] text-teal-800/90 font-medium">
                          <Sparkles className="h-3 w-3 text-teal-600 shrink-0" />
                          <span>{taskItem.reason}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Add to Action Items button */}
                  <div className="flex items-center self-end sm:self-center shrink-0 pt-1 sm:pt-0">
                    {isSaved ? (
                      <span className="inline-flex items-center gap-1 rounded-xl bg-teal-50 border border-teal-200/80 px-2.5 py-1.5 text-[11px] font-semibold text-teal-700">
                        <Check className="h-3.5 w-3.5 text-teal-600" />
                        In Action Items
                      </span>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        isLoading={isSaving}
                        onClick={() => handleSaveToTasks(taskItem)}
                        className="rounded-xl border-teal-200/80 bg-teal-50/70 text-teal-700 hover:bg-teal-100 text-xs font-semibold py-1.5 px-3 h-auto"
                      >
                        <Plus className="h-3.5 w-3.5 mr-1 text-teal-600" />
                        Add to Tasks
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
            No specific sequence yet today. Check in with your mood or add a task to build your personalized rhythm.
          </div>
        )}
      </div>

      {/* Wellness Activities Section (if available) */}
      {parsed.wellnessActivities && parsed.wellnessActivities.length > 0 && (
        <div className="mt-6 pt-5 border-t border-slate-100 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5">
            <Heart className="h-3.5 w-3.5 text-teal-600" />
            Mindful Wellness Moments
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {parsed.wellnessActivities.map((act, idx) => {
              const isMove = act.type === "move";
              const ActivityIcon = isMove ? Footprints : Wind;
              const isSaved = isTaskSaved(act.title);
              const isSaving = savingTask[act.title];

              return (
                <div
                  key={idx}
                  className="rounded-2xl border border-teal-100 bg-gradient-to-br from-teal-50/60 to-white p-3.5 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-100 text-teal-700">
                      <ActivityIcon className="h-4 w-4" />
                    </div>
                    <div className="space-y-0.5 min-w-0">
                      <h6 className="text-xs font-bold text-slate-800">
                        {act.title}
                      </h6>
                      <p className="text-[11px] text-slate-600 leading-snug">
                        {act.description}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 self-center">
                    {isSaved ? (
                      <span className="text-[10px] font-semibold text-teal-700 flex items-center gap-1 bg-teal-50 px-2 py-1 rounded-lg">
                        <Check className="h-3 w-3" />
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => handleSaveWellnessAsTask(act)}
                        className="text-[11px] font-semibold text-teal-700 hover:text-teal-800 bg-white hover:bg-teal-50 border border-teal-200/80 px-2 py-1 rounded-lg transition flex items-center gap-1 cursor-pointer"
                        title="Add this wellness activity to your action items"
                      >
                        <Plus className="h-3 w-3" />
                        Task
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Capacity Budget & Plan Accept/Reject Bar */}
      <div className="mt-6 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
          {activePlan.meta?.availableMinutes > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
              Capacity: {activePlan.meta?.totalScheduledMinutes ?? 0} / {activePlan.meta.availableMinutes} min
            </span>
          )}
          {activePlan.meta?.workflowIterations > 1 && (
            <span className="rounded-md bg-cyan-50 px-2 py-0.5 font-medium text-cyan-800 border border-cyan-200/60">
              Refined ({activePlan.meta.workflowIterations} passes)
            </span>
          )}
          {(activePlan.status || activePlan.plan?.status) &&
            (activePlan.status || activePlan.plan?.status) !== "suggested" && (
              <span
                className={`rounded-md px-2 py-0.5 font-bold capitalize ${
                  (activePlan.status || activePlan.plan?.status) === "accepted"
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {activePlan.status || activePlan.plan?.status}
              </span>
            )}
        </div>
        {planId && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handlePlanDecision("accept")}
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 transition cursor-pointer"
            >
              Accept plan
            </button>
            <button
              type="button"
              onClick={() => handlePlanDecision("reject")}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 transition cursor-pointer"
            >
              Reject
            </button>
          </div>
        )}
      </div>

      {/* Was this plan helpful? Feedback Section */}
      <div className="mt-3 pt-3 border-t border-slate-100/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-slate-600 font-medium">
          <span>Was this plan helpful?</span>
          {feedbackSubmitted && (
            <span className="inline-flex items-center gap-1 text-teal-700 bg-teal-50 px-2.5 py-0.5 rounded-full font-semibold text-[11px] border border-teal-200/60 animate-in fade-in">
              <Check className="h-3 w-3 text-teal-600" />
              Thanks for the feedback
            </span>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
          {!feedbackSubmitted ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleRate("up")}
                disabled={isSubmittingFeedback}
                aria-label="Thumbs up"
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition cursor-pointer shadow-2xs",
                  selectedRating === "up"
                    ? "bg-teal-600 text-white border-teal-600"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300"
                )}
              >
                <ThumbsUp className="h-3.5 w-3.5" />
                <span>Yes</span>
              </button>
              <button
                type="button"
                onClick={() => handleRate("down")}
                disabled={isSubmittingFeedback}
                aria-label="Thumbs down"
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition cursor-pointer shadow-2xs",
                  selectedRating === "down"
                    ? "bg-rose-50 text-rose-700 border-rose-300"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300"
                )}
              >
                <ThumbsDown className="h-3.5 w-3.5" />
                <span>No</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-slate-500 text-xs">
              {selectedRating === "up" ? (
                <span className="inline-flex items-center gap-1.5 text-teal-700 font-semibold bg-teal-50/80 px-2.5 py-1 rounded-lg border border-teal-200/50">
                  <ThumbsUp className="h-3.5 w-3.5 fill-teal-600 text-teal-600" />
                  Helpful
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-rose-700 font-semibold bg-rose-50/80 px-2.5 py-1 rounded-lg border border-rose-200/50">
                  <ThumbsDown className="h-3.5 w-3.5 fill-rose-600 text-rose-600" />
                  Not helpful{reasonInput ? `: "${reasonInput}"` : ""}
                </span>
              )}
            </div>
          )}

          {showReasonInput && !feedbackSubmitted && (
            <form onSubmit={handleDownSubmit} className="flex items-center gap-1.5 w-full sm:w-auto animate-in fade-in duration-200">
              <input
                type="text"
                value={reasonInput}
                onChange={(e) => setReasonInput(e.target.value)}
                maxLength={200}
                placeholder="What could be improved? (optional)"
                className="text-xs px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-teal-500 w-full sm:w-56"
              />
              <button
                type="submit"
                disabled={isSubmittingFeedback}
                className="shrink-0 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold cursor-pointer transition shadow-2xs"
              >
                Submit
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export default DayPlanCard;
