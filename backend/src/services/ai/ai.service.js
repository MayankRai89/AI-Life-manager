import logger from "../../utils/logger.js";
import { getTemperatureConfig } from "./temperature.service.js";
import {
  dailySuggestionPrompt,
  moodAnalysisPrompt,
  taskPrioritizationPrompt,
  quickChatPrompt,
  buildContextExtractionPrompt,
  buildNudgePrompt,
} from "./promptTemplate.js";
import {
  classifyProviderError,
  estimateCostUsd,
  isProviderAvailable,
  recordProviderSuccess,
  recordProviderFailure,
  getProviderTelemetry,
} from "./providerMetrics.js";
import {
  dayPlanOutputSchema,
  taskPrioritizationOutputSchema,
  nudgeOutputSchema,
  contextExtractionOutputSchema,
  validateWithSchema,
} from "./schemas.js";
import { buildCacheKey, getCachedValue, setCachedValue } from "./cache.js";

const PROVIDER_TIMEOUT_MS = Number.parseInt(
  process.env.AI_PROVIDER_TIMEOUT_MS || "10000",
  10
);
const MAX_RETRIES_PER_PROVIDER = Number.parseInt(
  process.env.AI_PROVIDER_RETRIES || "1",
  10
);

export const AI_MODE = process.env.AI_MODE || "fallback";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Parses and extracts JSON object safely from raw text or markdown fence.
 */
export const extractAndParseJSON = (text) => {
  if (!text || typeof text !== "string") return null;
  const cleaned = text
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {
        return null;
      }
    }
    return null;
  }
};

export const validateDayPlanShape = (data) =>
  validateWithSchema(dayPlanOutputSchema, data).success;

export const validateTaskPrioritizationShape = (data) =>
  validateWithSchema(taskPrioritizationOutputSchema, data).success;

export const validateNudgeShape = (data) =>
  validateWithSchema(nudgeOutputSchema, data).success;

export const validateContextExtractionShape = (data) =>
  validateWithSchema(contextExtractionOutputSchema, data).success;

export const getProviderOrder = () => {
  const envOrder = process.env.AI_PROVIDER_ORDER;
  if (envOrder) {
    const parsed = envOrder
      .split(",")
      .map((p) => p.trim().toLowerCase())
      .filter((p) => ["gemini", "mistral", "cohere"].includes(p));
    if (parsed.length > 0) return parsed;
  }
  return ["gemini", "mistral", "cohere"];
};

const normalizeTokenUsage = (raw = {}) => {
  const inputTokens = Number(raw.inputTokens) || 0;
  const outputTokens = Number(raw.outputTokens) || 0;
  const totalTokens = Number(raw.totalTokens) || inputTokens + outputTokens;
  return { inputTokens, outputTokens, totalTokens };
};

// ============================================================
// PROVIDER ADAPTERS (normalized: text, provider, duration, tokenUsage, error, errorType, retryable)
// ============================================================

const callGemini = async (prompt, temperature = 0.7, maxTokens = 1024) => {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const apiKey =
      process.env.GOOGLE_API_KEY ||
      process.env.GEMINI_API_KEY ||
      process.env.GEMNI_API;
    if (!apiKey) {
      const cls = classifyProviderError("Gemini API key not configured", 401);
      return {
        provider: "gemini",
        text: null,
        duration: Date.now() - start,
        tokenUsage: normalizeTokenUsage(),
        error: "Gemini API key not configured",
        errorType: cls.type,
        retryable: false,
      };
    }

    const model =
      process.env.GEMINI_MODEL || process.env.GOOGLE_MODEL || "gemini-2.0-flash";

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature,
            maxOutputTokens: Math.max(maxTokens, 512),
          },
        }),
      }
    );

    const data = await response.json();
    if (!response.ok) {
      const msg = data?.error?.message || "Gemini API error";
      const cls = classifyProviderError(msg, response.status);
      throw Object.assign(new Error(msg), { errorType: cls.type, retryable: cls.retryable });
    }

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const meta = data?.usageMetadata || {};
    const tokenUsage = normalizeTokenUsage({
      inputTokens: meta.promptTokenCount,
      outputTokens: meta.candidatesTokenCount,
      totalTokens: meta.totalTokenCount,
    });

    return {
      provider: "gemini",
      text: text.trim(),
      duration: Date.now() - start,
      tokenUsage,
      error: null,
      errorType: null,
      retryable: false,
    };
  } catch (err) {
    const msg =
      err.name === "AbortError"
        ? `Gemini timeout (>${PROVIDER_TIMEOUT_MS}ms)`
        : err.message;
    const cls = err.errorType
      ? { type: err.errorType, retryable: Boolean(err.retryable) }
      : classifyProviderError(msg);
    logger.warn(`[AI] Gemini failed (${cls.type}): ${msg}`);
    return {
      provider: "gemini",
      text: null,
      duration: Date.now() - start,
      tokenUsage: normalizeTokenUsage(),
      error: msg,
      errorType: cls.type,
      retryable: cls.retryable,
    };
  } finally {
    clearTimeout(timer);
  }
};

const callMistral = async (prompt, temperature = 0.7, maxTokens = 1024) => {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const apiKey = process.env.MISTRALAI_API_KEY;
    if (!apiKey) {
      const cls = classifyProviderError("Mistral API key not configured", 401);
      return {
        provider: "mistral",
        text: null,
        duration: Date.now() - start,
        tokenUsage: normalizeTokenUsage(),
        error: "Mistral API key not configured",
        errorType: cls.type,
        retryable: false,
      };
    }

    const response = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: process.env.MISTRAL_MODEL || "mistral-small-latest",
        messages: [{ role: "user", content: prompt }],
        temperature,
        max_tokens: maxTokens,
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      const msg = data?.message || data?.error?.message || "Mistral API error";
      const cls = classifyProviderError(msg, response.status);
      throw Object.assign(new Error(msg), { errorType: cls.type, retryable: cls.retryable });
    }

    const text = data?.choices?.[0]?.message?.content || "";
    const usage = data?.usage || {};
    const tokenUsage = normalizeTokenUsage({
      inputTokens: usage.prompt_tokens,
      outputTokens: usage.completion_tokens,
      totalTokens: usage.total_tokens,
    });

    return {
      provider: "mistral",
      text: text.trim(),
      duration: Date.now() - start,
      tokenUsage,
      error: null,
      errorType: null,
      retryable: false,
    };
  } catch (err) {
    const msg =
      err.name === "AbortError"
        ? `Mistral timeout (>${PROVIDER_TIMEOUT_MS}ms)`
        : err.message;
    const cls = err.errorType
      ? { type: err.errorType, retryable: Boolean(err.retryable) }
      : classifyProviderError(msg);
    logger.warn(`[AI] Mistral failed (${cls.type}): ${msg}`);
    return {
      provider: "mistral",
      text: null,
      duration: Date.now() - start,
      tokenUsage: normalizeTokenUsage(),
      error: msg,
      errorType: cls.type,
      retryable: cls.retryable,
    };
  } finally {
    clearTimeout(timer);
  }
};

const callCohere = async (prompt, temperature = 0.7, maxTokens = 1024) => {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    const apiKey = process.env.COHERE_API_KEY;
    if (!apiKey) {
      const cls = classifyProviderError("Cohere API key not configured", 401);
      return {
        provider: "cohere",
        text: null,
        duration: Date.now() - start,
        tokenUsage: normalizeTokenUsage(),
        error: "Cohere API key not configured",
        errorType: cls.type,
        retryable: false,
      };
    }

    const response = await fetch("https://api.cohere.com/v2/chat", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "X-Client-Name": "ai-life-manager",
      },
      body: JSON.stringify({
        model: process.env.COHERE_MODEL || "command-a-03-2025",
        messages: [{ role: "user", content: prompt }],
        temperature,
        max_tokens: maxTokens,
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      const msg = data?.message || "Cohere API error";
      const cls = classifyProviderError(msg, response.status);
      throw Object.assign(new Error(msg), { errorType: cls.type, retryable: cls.retryable });
    }

    const text = data?.message?.content?.[0]?.text || "";
    const tokens = data?.usage?.billed_units || data?.usage?.tokens || {};
    const tokenUsage = normalizeTokenUsage({
      inputTokens: tokens.input_tokens,
      outputTokens: tokens.output_tokens,
    });

    return {
      provider: "cohere",
      text: text.trim(),
      duration: Date.now() - start,
      tokenUsage,
      error: null,
      errorType: null,
      retryable: false,
    };
  } catch (err) {
    const msg =
      err.name === "AbortError"
        ? `Cohere timeout (>${PROVIDER_TIMEOUT_MS}ms)`
        : err.message;
    const cls = err.errorType
      ? { type: err.errorType, retryable: Boolean(err.retryable) }
      : classifyProviderError(msg);
    logger.warn(`[AI] Cohere failed (${cls.type}): ${msg}`);
    return {
      provider: "cohere",
      text: null,
      duration: Date.now() - start,
      tokenUsage: normalizeTokenUsage(),
      error: msg,
      errorType: cls.type,
      retryable: cls.retryable,
    };
  } finally {
    clearTimeout(timer);
  }
};

const providerCallers = {
  gemini: callGemini,
  mistral: callMistral,
  cohere: callCohere,
};

/**
 * Invokes a single provider with exponential backoff + jitter on transient errors only.
 */
async function invokeWithRetry(providerName, caller, prompt, temperature, maxTokens) {
  const maxAttempts = process.env.NODE_ENV === "test" ? 1 : 1 + MAX_RETRIES_PER_PROVIDER;
  let lastResult = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    lastResult = await caller(prompt, temperature, maxTokens);
    if (!lastResult.error && lastResult.text) {
      return lastResult;
    }
    if (!lastResult.retryable || attempt === maxAttempts) {
      return lastResult;
    }
    const baseDelay = 250 * Math.pow(2, attempt - 1);
    const jitter = Math.floor(Math.random() * 150);
    await sleep(baseDelay + jitter);
  }
  return lastResult;
}

/**
 * Quality-oriented response scorer for fanout mode.
 * Prioritizes schema correctness, contextual structure, and latency — NOT raw word count.
 */
const scoreResponse = (result, schemaValidator, parsedData) => {
  if (!result || result.error || !result.text) return 0;
  let score = 50;

  if (schemaValidator) {
    if (parsedData) score += 30;
    else return 0;
    if (typeof parsedData.summary === "string" && parsedData.summary.length >= 20) {
      score += 10;
    }
    if (Array.isArray(parsedData.focusTasks) && parsedData.focusTasks.length > 0) {
      score += 10;
    }
    if (Array.isArray(parsedData.tasks) && parsedData.tasks.length > 0) {
      score += 10;
    }
  } else {
    const trimmed = result.text.trim();
    if (trimmed.length >= 40 && trimmed.length <= 2500) score += 25;
    if (/\n|-|\d\./.test(trimmed)) score += 10;
  }

  // Gentle latency penalty (up to -20)
  const latencyPenalty = Math.max(0, (result.duration - 1500) / 250);
  score -= Math.min(latencyPenalty, 20);

  return Math.max(1, Number(score.toFixed(1)));
};

/**
 * Sequential Fallback Runner with circuit breakers & schema validation.
 */
export const executeFallback = async (
  prompt,
  temperature = 0.7,
  maxTokens = 1024,
  schemaValidator = null
) => {
  const order = getProviderOrder();
  const errors = [];
  const start = Date.now();
  const enforceBreakers = process.env.NODE_ENV !== "test";

  for (const providerName of order) {
    const caller = providerCallers[providerName];
    if (!caller) continue;

    if (enforceBreakers && !isProviderAvailable(providerName)) {
      errors.push(`${providerName}: circuit open`);
      continue;
    }

    logger.info(`[AI Orchestrator: Fallback] Trying provider '${providerName}'...`);
    try {
      const result = await invokeWithRetry(
        providerName,
        caller,
        prompt,
        temperature,
        maxTokens
      );
      if (result.error || !result.text) {
        const errMsg = result.error || "Empty response";
        recordProviderFailure(providerName, errMsg, result.errorType || "empty");
        errors.push(`${providerName}: ${errMsg}`);
        logger.warn(`[AI Orchestrator: Fallback] ${providerName} unavailable: ${errMsg}`);
        continue;
      }

      let parsedData = result.text;
      if (schemaValidator) {
        const parsedJson = extractAndParseJSON(result.text);
        if (!parsedJson || !schemaValidator(parsedJson)) {
          const validationErr = `${providerName}: Response failed schema validation`;
          recordProviderFailure(providerName, validationErr, "schema_invalid");
          errors.push(validationErr);
          logger.warn(`[AI Orchestrator: Fallback] ${validationErr}`);
          continue;
        }
        parsedData = parsedJson;
      }

      const tokenUsage = normalizeTokenUsage(result.tokenUsage);
      recordProviderSuccess(providerName, result.duration, tokenUsage);
      const latencyMs = Date.now() - start;
      const estimatedCostUsd = estimateCostUsd(
        providerName,
        tokenUsage.inputTokens,
        tokenUsage.outputTokens
      );

      logger.info(
        `[AI Orchestrator: Fallback] Success with provider '${providerName}' (${latencyMs}ms)`
      );

      return {
        data: parsedData,
        providerUsed: result.provider,
        latencyMs,
        tokenUsage,
        estimatedCostUsd,
        cached: false,
        text: result.text,
        provider: result.provider,
        duration: result.duration,
      };
    } catch (err) {
      const cls = classifyProviderError(err.message);
      recordProviderFailure(providerName, err.message, cls.type);
      errors.push(`${providerName}: ${err.message}`);
      logger.warn(`[AI Orchestrator: Fallback] Error in ${providerName}: ${err.message}`);
    }
  }

  throw new Error(`All AI fallback providers failed: ${errors.join(" | ")}`);
};

/**
 * Parallel Fan-Out Runner (use only when AI_MODE=fanout is explicitly chosen).
 */
export const executeFanout = async (
  prompt,
  temperature = 0.7,
  maxTokens = 1024,
  schemaValidator = null
) => {
  const start = Date.now();
  const order = getProviderOrder().filter((p) =>
    process.env.NODE_ENV === "test" ? true : isProviderAvailable(p)
  );
  const targets = order.length > 0 ? order : getProviderOrder();

  const results = await Promise.all(
    targets.map((name) => providerCallers[name](prompt, temperature, maxTokens))
  );

  const scored = results.map((r) => {
    let valid = !r.error && !!r.text;
    let parsed = null;
    if (valid && schemaValidator) {
      parsed = extractAndParseJSON(r.text);
      if (!parsed || !schemaValidator(parsed)) {
        valid = false;
        recordProviderFailure(r.provider, "Schema validation failed", "schema_invalid");
      }
    }
    if (valid) {
      recordProviderSuccess(r.provider, r.duration, r.tokenUsage);
    } else if (r.error) {
      recordProviderFailure(r.provider, r.error, r.errorType || "unknown");
    }
    return {
      ...r,
      parsed,
      valid,
      score: valid ? scoreResponse(r, schemaValidator, parsed) : 0,
    };
  });

  const successful = scored.filter((r) => r.valid);
  if (successful.length === 0) {
    throw new Error(
      "All AI providers failed: " +
        results
          .map((r) => r.error || (r.text ? "Failed schema validation" : "No text"))
          .join(" | ")
    );
  }

  const best = successful.sort((a, b) => b.score - a.score)[0];
  const latencyMs = Date.now() - start;
  const tokenUsage = normalizeTokenUsage(best.tokenUsage);

  return {
    data: best.parsed !== null ? best.parsed : best.text,
    providerUsed: best.provider,
    latencyMs,
    tokenUsage,
    estimatedCostUsd: estimateCostUsd(
      best.provider,
      tokenUsage.inputTokens,
      tokenUsage.outputTokens
    ),
    cached: false,
    text: best.text,
    provider: best.provider,
    duration: best.duration,
    allProviders: scored.map(({ provider, duration, score, error, valid }) => ({
      provider,
      duration,
      score,
      success: valid,
      error: error || (valid ? null : "Schema validation failed"),
    })),
  };
};

export const runAIOrchestrator = async (
  prompt,
  temperature = 0.7,
  maxTokens = 1024,
  schemaValidator = null,
  cacheOptions = null
) => {
  if (cacheOptions?.key && process.env.NODE_ENV !== "test") {
    const cached = await getCachedValue(cacheOptions.key);
    if (cached) {
      return { ...cached, cached: true };
    }
  }

  const mode = (process.env.AI_MODE || "fallback").toLowerCase().trim();
  const result =
    mode === "fanout"
      ? await executeFanout(prompt, temperature, maxTokens, schemaValidator)
      : await executeFallback(prompt, temperature, maxTokens, schemaValidator);

  if (cacheOptions?.key && process.env.NODE_ENV !== "test") {
    await setCachedValue(cacheOptions.key, result, cacheOptions.ttlSeconds || 300);
  }

  return result;
};

export const sendToAllProviders = async (
  prompt,
  temperature = 0.7,
  maxTokens = 1024
) => executeFanout(prompt, temperature, maxTokens, null);

// ============================================================
// HIGH-LEVEL AI ACTIONS
// ============================================================

export const generateDailySuggestion = async ({
  user,
  moodCheckIn,
  tasks,
  goals = [],
  preferences = null,
  availableMinutes = 360,
  feedbackIssues = [],
  recentCompletionAvg = null,
}) => {
  const { temperature, maxTokens } = getTemperatureConfig(
    "daily_suggestion",
    moodCheckIn
  );
  const prompt = dailySuggestionPrompt({
    user,
    moodCheckIn,
    tasks,
    goals,
    preferences,
    availableMinutes,
    feedbackIssues,
    recentCompletionAvg,
  });
  return runAIOrchestrator(prompt, temperature, maxTokens, validateDayPlanShape);
};

export const analyzeMoodPatterns = async ({ user, analytics, days = 30 }) => {
  const { temperature, maxTokens } = getTemperatureConfig("mood_analysis");
  const prompt = moodAnalysisPrompt({ user, analytics, days });
  const cacheKey = buildCacheKey("mood_analysis", {
    userId: String(user?._id || ""),
    days,
    totalEntries: analytics?.summary?.totalEntries || 0,
    avgMood: analytics?.summary?.avgMood || 0,
  });
  return runAIOrchestrator(prompt, temperature, maxTokens, null, {
    key: cacheKey,
    ttlSeconds: 600,
  });
};

export const prioritizeTasks = async ({
  user,
  moodCheckIn,
  tasks,
  goals = [],
  availableMinutes = 360,
}) => {
  const { temperature, maxTokens } = getTemperatureConfig(
    "task_prioritization",
    moodCheckIn
  );
  const prompt = taskPrioritizationPrompt({
    user,
    moodCheckIn,
    tasks,
    goals,
    availableMinutes,
  });
  return runAIOrchestrator(
    prompt,
    temperature,
    maxTokens,
    validateTaskPrioritizationShape
  );
};

export const quickChat = async ({
  user,
  message,
  moodCheckIn = null,
  tasks = [],
  goals = [],
  preferences = null,
  historyMessages = [],
}) => {
  const { temperature, maxTokens } = getTemperatureConfig("quick_chat");
  const prompt = quickChatPrompt({
    user,
    message,
    moodCheckIn,
    tasks,
    goals,
    preferences,
    historyMessages,
  });
  return runAIOrchestrator(prompt, temperature, maxTokens);
};

export const getDerivedContext = async (note) => {
  if (!note || !note.trim()) return "";
  try {
    const { system, user } = buildContextExtractionPrompt(note.trim());
    const combinedPrompt = `${system}\n\n${user}`;
    const result = await executeFallback(
      combinedPrompt,
      0.2,
      150,
      validateContextExtractionShape
    );
    const parsed = result.data;
    return typeof parsed?.derivedContext === "string"
      ? parsed.derivedContext.trim().slice(0, 200)
      : "";
  } catch (err) {
    logger.warn(`[AI] getDerivedContext failed (non-blocking): ${err.message}`);
    return "";
  }
};

export const getNudge = async ({
  user,
  moodCheckIn,
  capacityLevel,
  tasksCompletedToday,
  minutesSinceLastBreak,
  preferences = null,
}) => {
  const { system, user: userPrompt } = buildNudgePrompt({
    user,
    moodCheckIn,
    capacityLevel,
    tasksCompletedToday,
    minutesSinceLastBreak,
    preferences,
  });

  const combinedPrompt = `${system}\n\n${userPrompt}`;

  try {
    const result = await executeFallback(
      combinedPrompt,
      0.8,
      250,
      validateNudgeShape
    );

    const parsed =
      result.data && typeof result.data === "object"
        ? result.data
        : extractAndParseJSON(result.text);

    if (!validateNudgeShape(parsed)) {
      return {
        data: {
          nudge:
            "Take a steady breath, drink a glass of water, and give your eyes a momentary rest.",
          category: "hydrate",
        },
        providerUsed: "local_fallback",
        latencyMs: result.latencyMs || 0,
      };
    }

    return {
      data: {
        nudge: parsed.nudge.trim(),
        category: parsed.category.toLowerCase().trim(),
      },
      providerUsed: result.providerUsed || result.provider || "fallback",
      latencyMs: result.latencyMs || result.duration || 0,
    };
  } catch (err) {
    logger.warn(`[AI] getNudge fallback used due to: ${err.message}`);
    return {
      data: {
        nudge:
          "Take a steady breath, drink a glass of water, and give your eyes a momentary rest.",
        category: "hydrate",
      },
      providerUsed: "local_fallback",
      latencyMs: 0,
    };
  }
};

export { getProviderTelemetry };

export default {
  AI_MODE,
  getProviderOrder,
  getProviderTelemetry,
  validateDayPlanShape,
  validateNudgeShape,
  validateTaskPrioritizationShape,
  validateContextExtractionShape,
  extractAndParseJSON,
  executeFallback,
  executeFanout,
  runAIOrchestrator,
  sendToAllProviders,
  generateDailySuggestion,
  analyzeMoodPatterns,
  prioritizeTasks,
  quickChat,
  getDerivedContext,
  getNudge,
};
