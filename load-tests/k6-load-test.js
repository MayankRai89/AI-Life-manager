import http from "k6/http";
import { check, sleep, group } from "k6";
import { Rate, Trend } from "k6/metrics";

/**
 * Progressive Load Test for AI Life Manager (100 -> 250 -> 500 -> 1000 VUs)
 * Usage:
 *   BASE_URL=http://localhost:3001 TEST_EMAIL=user@example.com TEST_PASSWORD=Password123! k6 run load-tests/k6-load-test.js
 *
 * For AI endpoints, keep AI calls mocked/cached in staging so you don't exhaust real LLM API quotas.
 */

const errorRate = new Rate("custom_error_rate");
const healthLatency = new Trend("health_latency_ms");
const tasksLatency = new Trend("tasks_latency_ms");
const prefsLatency = new Trend("prefs_latency_ms");

export const options = {
  stages: [
    { duration: "1m", target: 100 },
    { duration: "2m", target: 100 },
    { duration: "1m", target: 250 },
    { duration: "2m", target: 250 },
    { duration: "1m", target: 500 },
    { duration: "2m", target: 500 },
    { duration: "1m", target: 1000 },
    { duration: "2m", target: 1000 },
    { duration: "1m", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.02"],
    http_req_duration: ["p(95)<500", "p(99)<1200"],
    custom_error_rate: ["rate<0.02"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://localhost:3001";
const TEST_EMAIL = __ENV.TEST_EMAIL || "loadtest@example.com";
const TEST_PASSWORD = __ENV.TEST_PASSWORD || "LoadTestPassword123!";

export function setup() {
  // Attempt login; register first if user doesn't exist
  const loginRes = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ email: TEST_EMAIL, password: TEST_PASSWORD }),
    { headers: { "Content-Type": "application/json" } }
  );
  if (loginRes.status === 200) {
    return { token: loginRes.json("token") };
  }

  const regRes = http.post(
    `${BASE_URL}/api/auth/register`,
    JSON.stringify({
      username: `loadtest_${Date.now()}`,
      name: "Load Test User",
      email: TEST_EMAIL,
      password: TEST_PASSWORD,
      age: 25,
    }),
    { headers: { "Content-Type": "application/json" } }
  );

  return { token: regRes.json("token") };
}

export default function (data) {
  const authHeaders = {
    headers: {
      Authorization: `Bearer ${data.token}`,
      "Content-Type": "application/json",
    },
  };

  group("Health Readiness", () => {
    const res = http.get(`${BASE_URL}/api/health/ready`);
    healthLatency.add(res.timings.duration);
    const ok = check(res, { "ready 200": (r) => r.status === 200 });
    errorRate.add(!ok);
  });

  if (data.token) {
    group("Core Authenticated Reads", () => {
      const tRes = http.get(`${BASE_URL}/api/tasks?limit=20`, authHeaders);
      tasksLatency.add(tRes.timings.duration);
      const tOk = check(tRes, { "tasks 200": (r) => r.status === 200 });
      errorRate.add(!tOk);

      const pRes = http.get(`${BASE_URL}/api/preferences`, authHeaders);
      prefsLatency.add(pRes.timings.duration);
      const pOk = check(pRes, { "prefs 200": (r) => r.status === 200 });
      errorRate.add(!pOk);

      const gRes = http.get(`${BASE_URL}/api/goals`, authHeaders);
      const gOk = check(gRes, { "goals 200": (r) => r.status === 200 });
      errorRate.add(!gOk);

      const nRes = http.get(`${BASE_URL}/api/notifications`, authHeaders);
      const nOk = check(nRes, { "notifs 200": (r) => r.status === 200 });
      errorRate.add(!nOk);
    });
  }

  sleep(1);
}
