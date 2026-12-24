import { wrapUntrustedData, PROMPT_SAFETY_DIRECTIVE } from "./promptSafety.js";

/**
 * Prompt Template Version identifier
 */
export const PROMPT_VERSION = process.env.PROMPT_VERSION || "v2";

/**
 * System persona injected into every prompt
 */
export const SYSTEM_PERSONA = `You are an empathetic and intelligent AI Life Manager assistant.
Your role is to help users optimize their productivity, mental wellness, and daily planning
based on real data about their mood, tasks, goals, and schedule. Always be concise, kind, and actionable.
Give wellness and productivity suggestions only. Never give medical advice, diagnosis, or medication guidance. If health topics come up, suggest consulting a professional.
When interpreting a user's free-text note, extract only productivity-relevant signals (energy, focus, stress triggers, schedule conflicts). Never infer or name a medical condition, sleep disorder, or mental health diagnosis, even if the note describes symptoms.
${PROMPT_SAFETY_DIRECTIVE}`;

/**
 * Convert user medicalReport into short non-identifying flags.
 * Never includes raw conditions, medications, notes or document URLs in any prompt.
 * Only returns flags if user has explicitly consented to AI health-flag personalization.
 */
export const buildHealthFlags = (user, preferences = null) => {
  const consented =
    preferences?.aiConsent?.healthFlagsToAI !== undefined
      ? Boolean(preferences.aiConsent.healthFlagsToAI)
      : Boolean(user?.consent?.aiPersonalization);

  if (!consented) {
    return [];
  }

  const report = user?.medicalReport;
  if (!report) {
    return [];
  }

  const flags = new Set();
  const textBlob = [
    ...(report.conditions || []),
    ...(report.allergies || []),
    ...(report.medications || []),
    report.notes || "",
  ]
    .join(" ")
    .toLowerCase();

  if (!textBlob.trim()) {
    return [];
  }

  if (/vegan/.test(textBlob)) {
    flags.add("vegan diet preference");
  } else if (/vegetarian|veg\b/.test(textBlob)) {
    flags.add("vegetarian diet preference");
  }
  if (/lactose|dairy|milk/.test(textBlob)) {
    flags.add("dairy-free preference");
  }
  if (/celiac|gluten/.test(textBlob)) {
    flags.add("gluten-free preference");
  }
  if (/nut|peanut/.test(textBlob)) {
    flags.add("nut allergy safety precaution");
  }

  if (
    /asthma|breath|lung|cardiac|heart|hypertension|blood pressure|joint|knee|back pain|injury|surgery|fatigue/.test(
      textBlob
    )
  ) {
    flags.add("avoid intense exercise suggestions, favor low-impact movement");
  }

  if (/insomnia|sleep|restless/.test(textBlob)) {
    flags.add("prioritize gentle evening wind-down and sleep hygiene");
  }

  if (/migraine|headache|photophobia/.test(textBlob)) {
    flags.add("encourage screen breaks and low-stimulation environments");
  }
  if (/anxiety|panic|high stress/.test(textBlob)) {
    flags.add("favor calming pacing and mindfulness suggestions");
  }

  if (/dehydration|kidney|water/.test(textBlob)) {
    flags.add("promote regular hydration reminders");
  }

  if (flags.size === 0 && textBlob.trim().length > 0) {
    flags.add("favor gentle wellness routines and moderate pacing");
  }

  return Array.from(flags);
};

export const buildContextExtractionPrompt = (note) => {
  const system = `You extract short, factual, productivity-relevant context from a user's free-text note about how they're feeling.
You identify only concrete factors mentioned (sleep quality, specific stressors, deadlines, physical state, focus ability) — you do not diagnose, infer conditions, or add anything not stated. Keep the output to a single short phrase, under 12 words. You always respond with valid JSON only.
${PROMPT_SAFETY_DIRECTIVE}`;

  const user = `${wrapUntrustedData("mood_note", note, 800)}

Extract the key productivity-relevant factors as a short phrase.
If the note contains nothing concrete and relevant (e.g. just restates the mood), return an empty string.

Respond with JSON in exactly this shape:
{ "derivedContext": "short phrase or empty string" }`;

  return { system, user };
};

export const dailySuggestionPrompt = ({
  user,
  moodCheckIn,
  tasks = [],
  goals = [],
  preferences = null,
  availableMinutes = 360,
  feedbackIssues = [],
  recentCompletionAvg = null,
}) => {
  const name = user?.name || "Friend";
  const schedule = user?.schedule || {};
  const allowMood = preferences?.aiConsent?.moodContextToAI !== false;
  const allowTasks = preferences?.aiConsent?.taskContextToAI !== false;
  const allowNotes = Boolean(preferences?.aiConsent?.journalNotesToAI);

  const pendingTasks = allowTasks
    ? tasks
        .filter((t) => t.status === "pending" || t.status === "in_progress")
        .slice(0, 8)
        .map(
          (t) =>
            `  - [ID: ${t._id}] ${JSON.stringify(t.title)} [${t.priority} | ${t.category} | ${t.estimatedDuration || 30}m | energy:${t.energyRequired || "medium"}${
              t.dueDate ? ` | due ${new Date(t.dueDate).toLocaleDateString()}` : ""
            }]`
        )
        .join("\n")
    : "  (Task context sharing disabled by user consent)";

  const activeGoals = (goals || [])
    .filter((g) => g.status === "active")
    .slice(0, 5)
    .map((g) => `  - ${JSON.stringify(g.title)} (${g.horizon}, ${g.progress || 0}%)`)
    .join("\n");

  const healthFlags = buildHealthFlags(user, preferences);
  const healthSection = healthFlags.length
    ? `\n### Health & Wellness Considerations (Derived Non-Identifying Flags)\n${healthFlags
        .map((f) => `- ${f}`)
        .join("\n")}\n`
    : "";

  const correctionSection =
    feedbackIssues.length > 0
      ? `\n### Corrections Required From Previous Validation Pass\nFix ALL of these issues:\n${feedbackIssues
          .map((i) => `- ${i}`)
          .join("\n")}\n`
      : "";

  const moodSection = allowMood && moodCheckIn
    ? `- Mood: **${moodCheckIn.mood}** (Score: ${moodCheckIn.moodScore}/10)
- Energy Level: ${moodCheckIn.energyLevel}/10
- Stress Level: ${moodCheckIn.stressLevel}/10
- Today's Capacity: ${moodCheckIn.capacityLevel || "normal"}
${moodCheckIn.derivedContext ? `- Derived Context: ${wrapUntrustedData("derived_context", moodCheckIn.derivedContext, 200)}` : ""}
${allowNotes && moodCheckIn.note ? `- Personal Note: ${wrapUntrustedData("mood_note", moodCheckIn.note, 400)}` : ""}`
    : "- Mood context omitted per user preference; use balanced pacing.";

  return `${SYSTEM_PERSONA}

---

## Context for ${name}'s Day

### Current Mood & Wellbeing
${moodSection}

### Capacity & Schedule Constraints
- Maximum Schedulable Focus Time Today: **${availableMinutes} minutes** (DO NOT exceed this total!)
- Wake Time: ${schedule.wakeTime || "07:00"}
- Work Hours: ${schedule.workingHours?.start || "09:00"} – ${schedule.workingHours?.end || "18:00"}
- Sleep Time: ${schedule.sleepTime || "23:00"}
- Productivity Style: ${preferences?.productivityStyle || "flexible"}
- Preferred Break Duration: ${preferences?.preferredBreakMinutes || 15} min
- Communication Tone: ${preferences?.communicationStyle || "warm_supportive"}
${recentCompletionAvg !== null ? `- Historical Daily Completion Average: ${recentCompletionAvg} tasks/day` : ""}
${healthSection}
### Active Goals
${activeGoals || "  No active goals specified"}

### Pending Tasks
${pendingTasks || "  No pending tasks"}
${correctionSection}
---

## Instructions
Create a realistic, capacity-safe daily plan whose focus tasks sum to AT MOST ${availableMinutes} minutes.
Only include task IDs from Pending Tasks above. Explain briefly why each task fits.
Respond ONLY with a valid JSON object (no markdown fences, no comments, no extra commentary):
{
  "summary": "Warm, conversational 1-2 sentence message acknowledging the user's current state and pacing the day.",
  "orderedTaskIds": [],
  "focusTasks": [
    {
      "taskId": "matching task ID from Pending Tasks",
      "title": "Concise task title",
      "action": "Concrete next step",
      "reason": "Why it suits their energy, goals, and headspace",
      "timeSlot": "09:30 - 10:15",
      "estimatedMinutes": 30,
      "energyRequired": "medium"
    }
  ],
  "wellnessActivities": [
    {
      "title": "Activity name",
      "description": "Short practical guidance",
      "type": "rest"
    }
  ],
  "notes": "One empathetic insight about their rhythm and a supportive forward-looking note."
}`;
};

export const moodAnalysisPrompt = ({ user, analytics, days = 30 }) => {
  const { name } = user;
  const { summary, moodDistribution, topTriggers } = analytics;

  const distribution = Object.entries(moodDistribution || {})
    .map(([mood, count]) => `  - ${mood}: ${count} times`)
    .join("\n");

  const triggers = (topTriggers || [])
    .slice(0, 5)
    .map((t) => `  - "${t.trigger}": ${t.count} occurrences`)
    .join("\n");

  return `${SYSTEM_PERSONA}

---

## Mood Analytics Report for ${name} (Last ${days} Days)

### Summary Statistics
- Average Mood Score: ${summary.avgMood}/10
- Average Energy Level: ${summary.avgEnergy}/10
- Average Stress Level: ${summary.avgStress}/10
- Total Check-ins Logged: ${summary.totalEntries}

### Mood Distribution
${distribution || "  No distribution data available"}

### Top Recurring Triggers
${triggers || "  No trigger data available"}

---

## Instructions
Based on this data, provide:

**1. Dominant Mood Pattern**
Identify the main pattern and what it says about work-life balance.

**2. Positive Trends to Celebrate (2 items)**
Highlight genuine wins from the data.

**3. Actionable Improvements for Next Week (2 specific items)**
Concrete, realistic steps to improve mood or reduce stress.

**4. Overall Wellness Score**
Rate their mental wellness (1–10) with a 2-sentence explanation.

Be data-driven but human. Keep it under 350 words.`;
};

export const taskPrioritizationPrompt = ({
  user,
  moodCheckIn,
  tasks = [],
  goals = [],
  availableMinutes = 360,
}) => {
  const name = user?.name || "Friend";
  const mood = moodCheckIn?.mood || "neutral";
  const energyLevel = moodCheckIn?.energyLevel ?? 5;
  const stressLevel = moodCheckIn?.stressLevel ?? 5;

  const taskList = tasks
    .slice(0, 12)
    .map(
      (t, i) =>
        `  ${i + 1}. [ID: ${t._id}] ${JSON.stringify(t.title)} — priority:${t.priority} | importance:${t.importance || 3}/5 | est:${t.estimatedDuration || 30}m | energy:${t.energyRequired || "medium"} | ${t.category}${
          t.dueDate ? ` | due ${new Date(t.dueDate).toLocaleDateString()}` : ""
        }${t.dependencies?.length ? ` | dependsOn:${t.dependencies.join(",")}` : ""}`
    )
    .join("\n");

  const goalList = (goals || [])
    .filter((g) => g.status === "active")
    .slice(0, 5)
    .map((g) => `  - ${JSON.stringify(g.title)} (${g.category})`)
    .join("\n");

  return `${SYSTEM_PERSONA}

---

## Task Prioritization for ${name}

### Current Mental State & Capacity
- Mood: **${mood}**
- Energy: ${energyLevel}/10
- Stress: ${stressLevel}/10
- Capacity: ${moodCheckIn?.capacityLevel || "normal"}
- Available Focus Time: ${availableMinutes} minutes

### Active Goals
${goalList || "  None specified"}

### Task List
${taskList || "  No tasks available"}

---

## Instructions
Rank the tasks from most to least recommended for today. Respect dependencies and available time.
Score each task between 0.05 and 1.0 (higher = better fit right now).
Respond ONLY with valid JSON (no markdown fences, no extra text):
{
  "summary": "Brief 1-sentence pacing rationale tailored to current state.",
  "tasks": [
    {
      "taskId": "exact task ID from Task List",
      "title": "exact task title",
      "priorityScore": 0.92,
      "ranking": 1,
      "reason": "Short reason why this fits or should wait.",
      "suggestedTime": "09:30 - 10:15",
      "estimatedDuration": 30,
      "energyRequired": "medium",
      "postpone": false
    }
  ]
}`;
};

export const quickChatPrompt = ({
  user,
  message,
  moodCheckIn = null,
  tasks = [],
  goals = [],
  preferences = null,
  historyMessages = [],
}) => {
  const { name } = user || {};
  const allowMood = preferences?.aiConsent?.moodContextToAI !== false;
  const allowTasks = preferences?.aiConsent?.taskContextToAI !== false;

  const moodContext =
    allowMood && moodCheckIn
      ? `\n### User's Current State\n- Mood: ${moodCheckIn.mood} (${moodCheckIn.moodScore}/10)\n- Energy: ${moodCheckIn.energyLevel}/10 | Stress: ${moodCheckIn.stressLevel}/10 | Capacity: ${moodCheckIn.capacityLevel || "normal"}\n`
      : "";

  const activeTasks =
    allowTasks && Array.isArray(tasks)
      ? tasks
          .filter((t) => t.status === "pending" || t.status === "in_progress")
          .slice(0, 6)
          .map(
            (t) =>
              `- ${JSON.stringify(t.title)} [${t.priority}, ${t.estimatedDuration || 30}m${
                t.dueDate ? `, due ${new Date(t.dueDate).toLocaleDateString()}` : ""
              }]`
          )
          .join("\n")
      : "";

  const taskContext = activeTasks ? `\n### Pending Tasks\n${activeTasks}\n` : "";

  const activeGoals = (goals || [])
    .filter((g) => g.status === "active")
    .slice(0, 4)
    .map((g) => `- ${JSON.stringify(g.title)} (${g.horizon})`)
    .join("\n");
  const goalContext = activeGoals ? `\n### Active Goals\n${activeGoals}\n` : "";

  const healthFlags = buildHealthFlags(user, preferences);
  const healthContext = healthFlags.length
    ? `\n### Wellness Flags (non-identifying)\n${healthFlags.map((f) => `- ${f}`).join("\n")}\n`
    : "";

  const historyBlock =
    Array.isArray(historyMessages) && historyMessages.length > 0
      ? `\n### Relevant Recent Conversation Excerpts\n${historyMessages
          .map((m) => `[${m.role}]: ${wrapUntrustedData("history_msg", m.content, 300)}`)
          .join("\n")}\n`
      : "";

  const scheduleBlock = user?.schedule
    ? `\n### Schedule\n- Wake: ${user.schedule.wakeTime || "07:00"} | Work: ${user.schedule.workingHours?.start || "09:00"}-${user.schedule.workingHours?.end || "18:00"} | Sleep: ${user.schedule.sleepTime || "23:00"}\n`
    : "";

  return `${SYSTEM_PERSONA}

The user's name is ${name || "Friend"}. Preferred tone: ${preferences?.communicationStyle || "warm_supportive"}.
${scheduleBlock}${moodContext}${goalContext}${taskContext}${healthContext}${historyBlock}
### User Message
${wrapUntrustedData("chat_message", message, 1500)}

Respond helpfully, concisely, and warmly. Provide productivity and general wellness support only (never medical diagnoses or medication advice). Keep response under 300 words.`;
};

export const buildNudgePrompt = ({
  user,
  moodCheckIn,
  capacityLevel,
  tasksCompletedToday = 0,
  minutesSinceLastBreak = 0,
  preferences = null,
}) => {
  const healthFlags = buildHealthFlags(user, preferences);
  const healthContext =
    healthFlags.length > 0
      ? `Health flags (wellness adaptations only, no diagnoses):\n${healthFlags.map((f) => `- ${f}`).join("\n")}\n`
      : "";

  const system = `${SYSTEM_PERSONA}
You give gentle, in-the-moment wellness and focus nudges.
Your output must be JSON only matching the schema:
{
  "nudge": "1-2 warm, supportive sentences",
  "category": "eat" | "move" | "rest" | "hydrate" | "encouragement"
}`;

  const userPrompt = `Generate a warm, mindful nudge for ${user?.name || "the user"}.
Current State:
- Latest Mood: ${moodCheckIn?.mood || "balanced"} (Mood Score: ${moodCheckIn?.moodScore || 6}/10)
- Energy Level: ${moodCheckIn?.energyLevel || 6}/10, Stress Level: ${moodCheckIn?.stressLevel || 4}/10
- Capacity Level: ${capacityLevel || moodCheckIn?.capacityLevel || "normal"}
- Tasks Completed Today: ${tasksCompletedToday}
- Minutes Since Last Break: ${minutesSinceLastBreak} minutes
${healthContext}
Guidelines:
1. Provide 1 to 2 warm, empathetic, actionable sentences.
2. Choose exactly one category from: "eat", "move", "rest", "hydrate", "encouragement".
3. Return valid JSON only, no markdown formatting.`;

  return { system, user: userPrompt };
};
