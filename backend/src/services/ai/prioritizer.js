/**
 * Deterministic multi-factor task prioritizer.
 * Evaluates:
 * - Deadline urgency
 * - Priority / Importance
 * - Estimated duration vs available daily time
 * - Energy fit vs current user energy & mood
 * - Goal alignment
 * - Task dependencies
 */

const PRIORITY_WEIGHT = { urgent: 1.0, high: 0.78, medium: 0.52, low: 0.25 };
const ENERGY_MAP = { low: 1, medium: 2, high: 3 };

function inferTaskEnergy(task) {
  if (task.energyRequired && ENERGY_MAP[task.energyRequired]) {
    return task.energyRequired;
  }
  const metaFit = task.aiMetadata?.energyFit;
  if (metaFit === "low_energy") return "low";
  if (metaFit === "high_energy") return "high";
  return "medium";
}

function getUserEnergyBand(moodCheckIn) {
  const energy = Number(moodCheckIn?.energyLevel ?? 5);
  const stress = Number(moodCheckIn?.stressLevel ?? 5);
  const capacity = moodCheckIn?.capacityLevel || "normal";

  if (capacity === "light" || energy <= 3 || stress >= 8) return "low";
  if (capacity === "high" || (energy >= 7 && stress <= 5)) return "high";
  return "medium";
}

function calculateDeadlineScore(dueDate) {
  if (!dueDate) return 0.35;
  const now = Date.now();
  const due = new Date(dueDate).getTime();
  if (Number.isNaN(due)) return 0.35;
  const hoursUntilDue = (due - now) / (1000 * 60 * 60);
  if (hoursUntilDue <= 0) return 1.0; // Overdue
  if (hoursUntilDue <= 24) return 0.92;
  if (hoursUntilDue <= 72) return 0.72;
  if (hoursUntilDue <= 168) return 0.5;
  return 0.28;
}

function calculateEnergyFitScore(taskEnergy, userEnergy) {
  const t = ENERGY_MAP[taskEnergy] || 2;
  const u = ENERGY_MAP[userEnergy] || 2;
  if (t === u) return 1.0;
  if (t < u) return 0.85; // Easier than capacity — always doable
  if (t - u === 1) return 0.45; // Slightly demanding
  return 0.2; // High demand on low battery
}

function calculateGoalAlignment(task, goals = []) {
  if (!Array.isArray(goals) || goals.length === 0) return 0.5;
  const activeGoals = goals.filter((g) => g.status === "active");
  if (activeGoals.length === 0) return 0.5;

  const taskText = `${task.title || ""} ${task.category || ""} ${(task.tags || []).join(" ")}`.toLowerCase();
  for (const goal of activeGoals) {
    if (goal.category && goal.category === task.category) return 0.9;
    const words = String(goal.title || "")
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    if (words.some((w) => taskText.includes(w))) return 0.95;
  }
  return 0.4;
}

function formatSuggestedSlot(index, workingHours) {
  const startStr = workingHours?.start || "09:00";
  const [startH, startM] = startStr.split(":").map((n) => parseInt(n, 10) || 0);
  const offsetMinutes = startH * 60 + startM + index * 60;
  const slotStartH = Math.floor((offsetMinutes / 60) % 24);
  const slotStartM = offsetMinutes % 60;
  const slotEndH = Math.floor(((offsetMinutes + 45) / 60) % 24);
  const pad = (v) => String(v).padStart(2, "0");
  return `${pad(slotStartH)}:${pad(slotStartM)} - ${pad(slotEndH)}:${pad(slotStartM)}`;
}

/**
 * Computes effective daily available minutes scaled by mood capacity.
 */
export function computeAvailableCapacityMinutes({
  baseAvailableMinutes = 360,
  moodCheckIn = null,
}) {
  const base = Math.max(30, Math.min(960, Number(baseAvailableMinutes) || 360));
  const capacity = moodCheckIn?.capacityLevel || "normal";
  const stress = Number(moodCheckIn?.stressLevel ?? 5);
  const energy = Number(moodCheckIn?.energyLevel ?? 5);

  let multiplier = 1.0;
  if (capacity === "light") multiplier = 0.55;
  else if (capacity === "high") multiplier = 1.1;

  if (energy <= 3) multiplier *= 0.8;
  if (stress >= 8) multiplier *= 0.75;

  return Math.max(30, Math.round(base * multiplier));
}

/**
 * Scores and ranks tasks deterministically respecting dependencies & available time.
 */
export function scoreAndRankTasks({
  tasks = [],
  moodCheckIn = null,
  goals = [],
  workingHours = null,
  availableMinutes = 360,
}) {
  const userEnergy = getUserEnergyBand(moodCheckIn);
  const openTaskIds = new Set(tasks.map((t) => String(t._id)));

  const scored = tasks.map((task) => {
    const taskId = String(task._id);
    const taskEnergy = inferTaskEnergy(task);
    const duration = Math.max(5, Number(task.estimatedDuration) || 30);
    const importance = Math.min(5, Math.max(1, Number(task.importance) || 3)) / 5;
    const priorityW = PRIORITY_WEIGHT[task.priority] ?? 0.5;
    const deadlineW = calculateDeadlineScore(task.dueDate);
    const energyW = calculateEnergyFitScore(taskEnergy, userEnergy);
    const goalW = calculateGoalAlignment(task, goals);

    // Check unresolved dependencies within open task list
    const deps = (task.dependencies || []).map(String).filter((d) => openTaskIds.has(d));
    const hasBlockedDeps = deps.length > 0;

    let rawScore =
      deadlineW * 0.28 +
      priorityW * 0.22 +
      importance * 0.16 +
      energyW * 0.2 +
      goalW * 0.14;

    if (hasBlockedDeps) rawScore *= 0.65;

    const priorityScore = Number(Math.max(0.05, Math.min(1, rawScore)).toFixed(2));

    const reasons = [];
    if (deadlineW >= 0.9) reasons.push("due soon");
    if (energyW >= 0.85) reasons.push(`fits your ${userEnergy} energy`);
    if (energyW <= 0.45) reasons.push(`needs ${taskEnergy} energy (higher than current state)`);
    if (goalW >= 0.9) reasons.push("aligned with your active goals");
    if (hasBlockedDeps) reasons.push(`waiting on ${deps.length} dependency task(s)`);

    return {
      taskId,
      id: taskId,
      title: task.title,
      priorityScore,
      score: priorityScore,
      estimatedDuration: duration,
      energyRequired: taskEnergy,
      dependencies: deps,
      hasBlockedDeps,
      reason:
        reasons.length > 0
          ? `${reasons[0].charAt(0).toUpperCase() + reasons[0].slice(1)}${reasons.length > 1 ? `; ${reasons.slice(1).join(", ")}` : ""}.`
          : "Balanced fit for today's schedule.",
    };
  });

  // Sort: unblocked first, then highest score descending
  scored.sort((a, b) => {
    if (a.hasBlockedDeps !== b.hasBlockedDeps) return a.hasBlockedDeps ? 1 : -1;
    return b.priorityScore - a.priorityScore;
  });

  let usedMinutes = 0;
  return scored.map((item, idx) => {
    const fitsCapacity = usedMinutes + item.estimatedDuration <= availableMinutes;
    if (fitsCapacity && !item.hasBlockedDeps) {
      usedMinutes += item.estimatedDuration;
    }
    return {
      ...item,
      ranking: idx + 1,
      suggestedTime: formatSuggestedSlot(idx, workingHours),
      timeSlot: formatSuggestedSlot(idx, workingHours),
      postpone: !fitsCapacity || item.hasBlockedDeps,
    };
  });
}

export default {
  computeAvailableCapacityMinutes,
  scoreAndRankTasks,
};
