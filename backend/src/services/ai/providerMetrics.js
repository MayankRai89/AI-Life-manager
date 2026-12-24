/**
 * Tracks per-provider health, latency, token usage, estimated cost,
 * error classification, and circuit breaker state.
 */

const CIRCUIT_FAILURE_THRESHOLD = Number.parseInt(
  process.env.AI_CIRCUIT_FAILURE_THRESHOLD || "3",
  10
);
const CIRCUIT_OPEN_DURATION_MS = Number.parseInt(
  process.env.AI_CIRCUIT_OPEN_MS || "60000",
  10
);

// Approximate USD per 1M tokens (configurable/indicative for monitoring only)
const PROVIDER_PRICING_PER_1M = {
  gemini: { input: 0.1, output: 0.4 },
  mistral: { input: 0.2, output: 0.6 },
  cohere: { input: 0.5, output: 1.5 },
};

const createEmptyStats = (provider) => ({
  provider,
  calls: 0,
  successes: 0,
  failures: 0,
  consecutiveFailures: 0,
  circuitState: "closed", // closed | open | half_open
  circuitOpenedAt: null,
  totalLatencyMs: 0,
  avgLatencyMs: 0,
  inputTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
  estimatedCostUsd: 0,
  lastError: null,
  lastErrorType: null,
  lastSuccessAt: null,
  lastFailureAt: null,
  errorsByType: {},
});

const providerStats = new Map([
  ["gemini", createEmptyStats("gemini")],
  ["mistral", createEmptyStats("mistral")],
  ["cohere", createEmptyStats("cohere")],
]);

const getOrCreate = (provider) => {
  if (!providerStats.has(provider)) {
    providerStats.set(provider, createEmptyStats(provider));
  }
  return providerStats.get(provider);
};

/**
 * Classifies provider failures so retry logic only retries transient errors.
 */
export function classifyProviderError(errMessage = "", statusCode = null) {
  const msg = String(errMessage || "").toLowerCase();
  if (statusCode === 401 || statusCode === 403 || /api key|unauthorized|invalid key|not configured/.test(msg)) {
    return { type: "auth", retryable: false };
  }
  if (statusCode === 429 || /rate limit|too many requests|quota/.test(msg)) {
    return { type: "rate_limit", retryable: statusCode === 429 || /rate limit/.test(msg) };
  }
  if (/timeout|abort/.test(msg)) {
    return { type: "timeout", retryable: true };
  }
  if (statusCode >= 500 || /server error|bad gateway|unavailable|overloaded/.test(msg)) {
    return { type: "provider_5xx", retryable: true };
  }
  if (/network|econnrefused|enotfound|fetch failed/.test(msg)) {
    return { type: "network", retryable: true };
  }
  if (/schema|json/.test(msg)) {
    return { type: "schema_invalid", retryable: false };
  }
  return { type: "unknown", retryable: false };
}

export function estimateCostUsd(provider, inputTokens = 0, outputTokens = 0) {
  const rates = PROVIDER_PRICING_PER_1M[provider] || { input: 0.25, output: 0.75 };
  const cost = (inputTokens / 1_000_000) * rates.input + (outputTokens / 1_000_000) * rates.output;
  return Number(cost.toFixed(6));
}

export function isProviderAvailable(provider) {
  const s = getOrCreate(provider);
  if (s.circuitState === "closed") return true;
  if (s.circuitState === "open") {
    const elapsed = Date.now() - (s.circuitOpenedAt || 0);
    if (elapsed >= CIRCUIT_OPEN_DURATION_MS) {
      s.circuitState = "half_open";
      return true;
    }
    return false;
  }
  // half_open allows a single probe
  return true;
}

export function recordProviderSuccess(provider, latencyMs = 0, tokenUsage = {}) {
  const s = getOrCreate(provider);
  const inputTokens = Number(tokenUsage.inputTokens) || 0;
  const outputTokens = Number(tokenUsage.outputTokens) || 0;
  const totalTokens = Number(tokenUsage.totalTokens) || inputTokens + outputTokens;

  s.calls += 1;
  s.successes += 1;
  s.consecutiveFailures = 0;
  s.circuitState = "closed";
  s.circuitOpenedAt = null;
  s.totalLatencyMs += latencyMs;
  s.avgLatencyMs = Math.round(s.totalLatencyMs / Math.max(s.successes, 1));
  s.inputTokens += inputTokens;
  s.outputTokens += outputTokens;
  s.totalTokens += totalTokens;
  s.estimatedCostUsd = Number(
    (s.estimatedCostUsd + estimateCostUsd(provider, inputTokens, outputTokens)).toFixed(6)
  );
  s.lastSuccessAt = new Date().toISOString();
}

export function recordProviderFailure(provider, errorMsg, errorType = "unknown") {
  const s = getOrCreate(provider);
  s.calls += 1;
  s.failures += 1;
  s.consecutiveFailures += 1;
  s.lastError = String(errorMsg || "").slice(0, 240);
  s.lastErrorType = errorType;
  s.lastFailureAt = new Date().toISOString();
  s.errorsByType[errorType] = (s.errorsByType[errorType] || 0) + 1;

  // Open circuit on repeated failures (skip auth/missing-key only? Actually opening saves wasted calls!)
  if (s.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
    s.circuitState = "open";
    s.circuitOpenedAt = Date.now();
  }
}

export function getProviderTelemetry() {
  return Array.from(providerStats.values()).map((s) => ({
    provider: s.provider,
    circuitState: s.circuitState,
    calls: s.calls,
    successes: s.successes,
    failures: s.failures,
    errorRate: s.calls > 0 ? Number((s.failures / s.calls).toFixed(3)) : 0,
    avgLatencyMs: s.avgLatencyMs,
    tokenUsage: {
      inputTokens: s.inputTokens,
      outputTokens: s.outputTokens,
      totalTokens: s.totalTokens,
    },
    estimatedCostUsd: s.estimatedCostUsd,
    lastErrorType: s.lastErrorType,
    lastSuccessAt: s.lastSuccessAt,
    lastFailureAt: s.lastFailureAt,
    errorsByType: { ...s.errorsByType },
  }));
}

export function resetProviderMetrics() {
  for (const key of ["gemini", "mistral", "cohere"]) {
    providerStats.set(key, createEmptyStats(key));
  }
}

export default {
  classifyProviderError,
  estimateCostUsd,
  isProviderAvailable,
  recordProviderSuccess,
  recordProviderFailure,
  getProviderTelemetry,
  resetProviderMetrics,
};
