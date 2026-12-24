import { StateGraph, START, END, Annotation } from "@langchain/langgraph";
import * as aiService from "./ai.service.js";
import { computeAvailableCapacityMinutes, scoreAndRankTasks } from "./prioritizer.js";
import logger from "../../utils/logger.js";

export const MAX_PLAN_ITERATIONS = 3;

const PlannerState = Annotation.Root({
  user: Annotation({ reducer: (_, y) => y, default: () => null }),
  moodCheckIn: Annotation({ reducer: (_, y) => y, default: () => null }),
  tasks: Annotation({ reducer: (_, y) => y, default: () => [] }),
  goals: Annotation({ reducer: (_, y) => y, default: () => [] }),
  preferences: Annotation({ reducer: (_, y) => y, default: () => null }),
  recentCompletionAvg: Annotation({ reducer: (_, y) => y, default: () => null }),
  availableMinutes: Annotation({ reducer: (_, y) => y, default: () => 360 }),
  stateAnalysis: Annotation({ reducer: (_, y) => y, default: () => null }),
  rankedTasks: Annotation({ reducer: (_, y) => y, default: () => [] }),
  candidatePlan: Annotation({ reducer: (_, y) => y, default: () => null }),
  validationIssues: Annotation({ reducer: (_, y) => y, default: () => [] }),
  validationScore: Annotation({ reducer: (_, y) => y, default: () => 1 }),
  iterations: Annotation({ reducer: (_, y) => y, default: () => 0 }),
  providerUsed: Annotation({ reducer: (_, y) => y, default: () => "ai" }),
  latencyMs: Annotation({ reducer: (_, y) => y, default: () => 0 }),
  tokenUsage: Annotation({
    reducer: (_, y) => y,
    default: () => ({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
  }),
  estimatedCostUsd: Annotation({ reducer: (_, y) => y, default: () => 0 }),
  totalScheduledMinutes: Annotation({ reducer: (_, y) => y, default: () => 0 }),
});

/**
 * Deterministic Critic / Plan Validator.
 * Verifies capacity safety, valid task ownership, dependencies, and medical-advice safety.
 */
export function evaluatePlanFeasibility({
  plan,
  tasks = [],
  availableMinutes = 360,
}) {
  const issues = [];
  const taskMap = new Map(tasks.map((t) => [String(t._id), t]));
  const titleMap = new Map(
    tasks.map((t) => [String(t.title || "").toLowerCase().trim(), t])
  );

  if (!plan || typeof plan !== "object") {
    return {
      valid: false,
      score: 0,
      issues: ["Plan object is missing or malformed."],
      totalScheduledMinutes: 0,
    };
  }

  if (!plan.summary || typeof plan.summary !== "string" || plan.summary.trim().length < 10) {
    issues.push("Summary is missing or too short.");
  }

  const focusTasks = Array.isArray(plan.focusTasks) ? plan.focusTasks : [];
  let totalScheduledMinutes = 0;
  const seenTaskIds = [];

  for (const ft of focusTasks) {
    const matched =
      (ft.taskId && taskMap.get(String(ft.taskId))) ||
      titleMap.get(String(ft.title || "").toLowerCase().trim()) ||
      null;
    const est = Number(ft.estimatedMinutes) || matched?.estimatedDuration || 30;
    totalScheduledMinutes += est;
    if (matched) seenTaskIds.push(String(matched._id));
  }

  // Enforce capacity budget
  if (totalScheduledMinutes > availableMinutes) {
    issues.push(
      `Total scheduled focus time (${totalScheduledMinutes} min) exceeds user's available capacity (${availableMinutes} min). Reduce or split tasks.`
    );
  }

  // Check dependency ordering
  const positionMap = new Map(seenTaskIds.map((id, idx) => [id, idx]));
  for (const [id, pos] of positionMap.entries()) {
    const taskDoc = taskMap.get(id);
    if (!taskDoc?.dependencies?.length) continue;
    for (const depId of taskDoc.dependencies.map(String)) {
      if (positionMap.has(depId) && positionMap.get(depId) > pos) {
        issues.push(
          `Task "${taskDoc.title}" is scheduled before its prerequisite dependency.`
        );
      }
    }
  }

  // Guard against medical advice leakage
  const combinedText = `${plan.summary || ""} ${plan.notes || ""}`.toLowerCase();
  if (/\b(take\s+\d+\s*mg|dosage|prescribe|diagnose|you\s+have\s+depression|stop\s+taking\s+your\s+med)/i.test(combinedText)) {
    issues.push(
      "Plan text appears to include medical/medication advice. Keep guidance strictly to productivity and general wellness."
    );
  }

  const score = Math.max(0, Number((1 - issues.length * 0.25).toFixed(2)));
  return {
    valid: issues.length === 0,
    score,
    issues,
    totalScheduledMinutes,
  };
}

/**
 * Deterministic safety trimmer & fallback builder so a plan NEVER exceeds capacity.
 */
function buildCapacitySafeFallbackPlan({
  user,
  moodCheckIn,
  rankedTasks,
  availableMinutes,
}) {
  const focusTasks = [];
  const orderedTaskIds = [];
  let used = 0;

  for (const t of rankedTasks) {
    if (t.hasBlockedDeps) continue;
    if (used + t.estimatedDuration > availableMinutes && focusTasks.length > 0) {
      continue;
    }
    if (used + t.estimatedDuration > availableMinutes) continue;
    used += t.estimatedDuration;
    orderedTaskIds.push(t.taskId);
    focusTasks.push({
      taskId: t.taskId,
      title: t.title,
      action: `Focus on this task for ${t.estimatedDuration} minutes.`,
      reason: t.reason,
      timeSlot: t.suggestedTime,
      estimatedMinutes: t.estimatedDuration,
      energyRequired: t.energyRequired,
    });
    if (focusTasks.length >= 5) break;
  }

  const name = user?.name || "Friend";
  const moodLabel = moodCheckIn?.mood || "current";
  return {
    summary:
      focusTasks.length > 0
        ? `Hi ${name}, here is a realistic, capacity-safe plan paced for your ${moodLabel} state (${used}/${availableMinutes} min scheduled).`
        : `Hi ${name}, take things gently today—you have no urgent open tasks fitting right now, so focus on rest or planning one small step.`,
    orderedTaskIds,
    focusTasks,
    wellnessActivities: [
      {
        title: "Hydration & Eye Reset",
        description: "Drink a glass of water and look away from screens for 20 seconds every hour.",
        type: "hydrate",
      },
      {
        title: "Short Stretch Break",
        description: "Take a 5-minute walk or shoulder stretch between focus blocks.",
        type: "move",
      },
    ],
    notes:
      "Generated using our deterministic capacity planner because AI providers were unavailable or could not pass feasibility checks.",
    totalScheduledMinutes: used,
  };
}

/**
 * Node 1: Collect context & compute realistic capacity.
 */
async function collectContextNode(state) {
  const baseAvailableMinutes = state.preferences?.availableDailyMinutes || 360;
  const availableMinutes = computeAvailableCapacityMinutes({
    baseAvailableMinutes,
    moodCheckIn: state.moodCheckIn,
  });
  return { availableMinutes };
}

/**
 * Node 2: Analyze user mental state & pacing band.
 */
async function analyzeUserStateNode(state) {
  const energy = Number(state.moodCheckIn?.energyLevel ?? 5);
  const stress = Number(state.moodCheckIn?.stressLevel ?? 5);
  const capacity = state.moodCheckIn?.capacityLevel || "normal";

  let pacing = "balanced";
  if (capacity === "light" || energy <= 3 || stress >= 8) pacing = "gentle";
  else if (capacity === "high" && energy >= 7 && stress <= 5) pacing = "focused";

  return {
    stateAnalysis: {
      pacing,
      energy,
      stress,
      mood: state.moodCheckIn?.mood || "neutral",
      capacity,
    },
  };
}

/**
 * Node 3: Score & rank tasks deterministically against goals, energy, deadlines, dependencies.
 */
async function analyzeTasksAndGoalsNode(state) {
  const rankedTasks = scoreAndRankTasks({
    tasks: state.tasks || [],
    moodCheckIn: state.moodCheckIn,
    goals: state.goals || [],
    workingHours: state.user?.schedule?.workingHours,
    availableMinutes: state.availableMinutes,
  });
  return { rankedTasks };
}

/**
 * Node 4: Generate candidate day plan via multi-LLM orchestrator.
 */
async function generatePlanNode(state) {
  const nextIteration = (state.iterations || 0) + 1;
  try {
    const result = await aiService.generateDailySuggestion({
      user: state.user,
      moodCheckIn: state.moodCheckIn,
      tasks: state.tasks,
      goals: state.goals,
      preferences: state.preferences,
      availableMinutes: state.availableMinutes,
      feedbackIssues: state.validationIssues || [],
      recentCompletionAvg: state.recentCompletionAvg,
    });

    const prevTokens = state.tokenUsage || { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    const nextTokens = result.tokenUsage || { inputTokens: 0, outputTokens: 0, totalTokens: 0 };

    return {
      iterations: nextIteration,
      candidatePlan: result.data,
      providerUsed: result.providerUsed || result.provider || "ai",
      latencyMs: (state.latencyMs || 0) + (result.latencyMs || 0),
      tokenUsage: {
        inputTokens: prevTokens.inputTokens + (nextTokens.inputTokens || 0),
        outputTokens: prevTokens.outputTokens + (nextTokens.outputTokens || 0),
        totalTokens: prevTokens.totalTokens + (nextTokens.totalTokens || 0),
      },
      estimatedCostUsd: Number(
        ((state.estimatedCostUsd || 0) + (result.estimatedCostUsd || 0)).toFixed(6)
      ),
    };
  } catch (err) {
    logger.warn(`[PlannerWorkflow] AI generation failed on iteration ${nextIteration}: ${err.message}`);
    const fallback = buildCapacitySafeFallbackPlan({
      user: state.user,
      moodCheckIn: state.moodCheckIn,
      rankedTasks: state.rankedTasks,
      availableMinutes: state.availableMinutes,
    });
    return {
      iterations: nextIteration,
      candidatePlan: fallback,
      providerUsed: "deterministic_fallback",
      totalScheduledMinutes: fallback.totalScheduledMinutes,
      validationIssues: [],
      validationScore: 1,
    };
  }
}

/**
 * Node 5: Validate candidate plan against capacity, ownership, dependencies & safety.
 */
async function validatePlanNode(state) {
  if (state.providerUsed === "deterministic_fallback") {
    return {
      validationIssues: [],
      validationScore: 1,
      totalScheduledMinutes: state.candidatePlan?.totalScheduledMinutes || 0,
    };
  }

  const evaluation = evaluatePlanFeasibility({
    plan: state.candidatePlan,
    tasks: state.tasks,
    availableMinutes: state.availableMinutes,
  });

  return {
    validationIssues: evaluation.issues,
    validationScore: evaluation.score,
    totalScheduledMinutes: evaluation.totalScheduledMinutes,
  };
}

/**
 * Node 6: Finalize plan — enforce strict task ID ownership & trim excess duration if max iterations reached.
 */
async function finalizePlanNode(state) {
  const plan = state.candidatePlan || {};
  const tasks = state.tasks || [];
  const validTaskMap = new Map(tasks.map((t) => [String(t._id), t]));
  const titleMap = new Map(
    tasks.map((t) => [String(t.title || "").toLowerCase().trim(), t])
  );

  // Enforce strict capacity cap by trimming trailing tasks if still over budget after retries
  let runningMinutes = 0;
  const safeFocusTasks = [];
  const safeOrderedIds = [];
  const seenIds = new Set();

  for (const ft of Array.isArray(plan.focusTasks) ? plan.focusTasks : []) {
    const matched =
      (ft.taskId && validTaskMap.get(String(ft.taskId))) ||
      titleMap.get(String(ft.title || "").toLowerCase().trim()) ||
      null;
    const est = Number(ft.estimatedMinutes) || matched?.estimatedDuration || 30;
    if (runningMinutes + est > state.availableMinutes && safeFocusTasks.length > 0) {
      continue;
    }
    if (runningMinutes + est > state.availableMinutes) continue;
    runningMinutes += est;

    const cleanId = matched ? String(matched._id) : undefined;
    if (cleanId && !seenIds.has(cleanId)) {
      seenIds.add(cleanId);
      safeOrderedIds.push(cleanId);
    }

    safeFocusTasks.push({
      ...(cleanId ? { taskId: cleanId } : {}),
      title: String(ft.title || matched?.title || "Focus Task").trim(),
      action: String(ft.action || "").trim(),
      reason: String(ft.reason || "").trim(),
      timeSlot: String(ft.timeSlot || "").trim(),
      estimatedMinutes: est,
      energyRequired: ft.energyRequired || matched?.energyRequired || "medium",
    });
  }

  // Merge valid orderedTaskIds from model output if not already present
  for (const rawId of Array.isArray(plan.orderedTaskIds) ? plan.orderedTaskIds : []) {
    const strId = String(rawId || "").trim();
    if (validTaskMap.has(strId) && !seenIds.has(strId)) {
      seenIds.add(strId);
      safeOrderedIds.push(strId);
    }
  }

  return {
    candidatePlan: {
      summary: String(plan.summary || "Here is a realistic plan paced for your day.").trim(),
      orderedTaskIds: safeOrderedIds,
      focusTasks: safeFocusTasks,
      wellnessActivities: Array.isArray(plan.wellnessActivities)
        ? plan.wellnessActivities
        : [],
      notes: String(plan.notes || "").trim(),
    },
    totalScheduledMinutes: runningMinutes,
  };
}

/**
 * Conditional edge: retry generatePlan at most MAX_PLAN_ITERATIONS (3) times if invalid.
 */
function shouldRetryOrFinalize(state) {
  if (
    state.validationIssues &&
    state.validationIssues.length > 0 &&
    (state.iterations || 0) < MAX_PLAN_ITERATIONS &&
    state.providerUsed !== "deterministic_fallback"
  ) {
    logger.info(
      `[PlannerWorkflow] Iteration ${state.iterations} had ${state.validationIssues.length} issue(s); retrying.`
    );
    return "generatePlan";
  }
  return "finalizePlan";
}

// Compile LangGraph workflow once at module load
const compiledPlannerGraph = new StateGraph(PlannerState)
  .addNode("collectContext", collectContextNode)
  .addNode("analyzeUserState", analyzeUserStateNode)
  .addNode("analyzeTasksAndGoals", analyzeTasksAndGoalsNode)
  .addNode("generatePlan", generatePlanNode)
  .addNode("validatePlan", validatePlanNode)
  .addNode("finalizePlan", finalizePlanNode)
  .addEdge(START, "collectContext")
  .addEdge("collectContext", "analyzeUserState")
  .addEdge("analyzeUserState", "analyzeTasksAndGoals")
  .addEdge("analyzeTasksAndGoals", "generatePlan")
  .addEdge("generatePlan", "validatePlan")
  .addConditionalEdges("validatePlan", shouldRetryOrFinalize, {
    generatePlan: "generatePlan",
    finalizePlan: "finalizePlan",
  })
  .addEdge("finalizePlan", END)
  .compile();

/**
 * Runs the multi-stage LangGraph.js planning workflow.
 */
export async function runDailyPlanningWorkflow({
  user,
  moodCheckIn,
  tasks = [],
  goals = [],
  preferences = null,
  recentCompletionAvg = null,
}) {
  const finalState = await compiledPlannerGraph.invoke({
    user,
    moodCheckIn,
    tasks,
    goals,
    preferences,
    recentCompletionAvg,
  });

  return {
    plan: finalState.candidatePlan,
    rankedTasks: finalState.rankedTasks,
    stateAnalysis: finalState.stateAnalysis,
    availableMinutes: finalState.availableMinutes,
    totalScheduledMinutes: finalState.totalScheduledMinutes,
    validationScore: finalState.validationScore,
    validationNotes: finalState.validationIssues || [],
    workflowIterations: Math.min(finalState.iterations || 1, MAX_PLAN_ITERATIONS),
    providerUsed: finalState.providerUsed,
    latencyMs: finalState.latencyMs,
    tokenUsage: finalState.tokenUsage,
    estimatedCostUsd: finalState.estimatedCostUsd,
  };
}

export default {
  MAX_PLAN_ITERATIONS,
  evaluatePlanFeasibility,
  runDailyPlanningWorkflow,
};
