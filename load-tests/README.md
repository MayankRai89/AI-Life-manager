# Load Testing AI Life Manager with k6

> **Important**: `k6` was NOT installed in the development environment used to prepare these scripts, so **no load test numbers are claimed or fabricated**. Execute this script against a staging environment with your target hardware before claiming 1,000 concurrent user capacity.

## Recommended Target Infrastructure Assumptions (1,000 Concurrent VUs)
- **API Tier**: 2–3 stateless Node.js 20+ instances behind Nginx/ALB (`min 2 vCPU / 2 GB RAM` each).
- **Worker Tier**: Separate BullMQ worker instances (`BULLMQ_CONCURRENCY=5`) so slow LLM calls do not block HTTP workers.
- **Database**: MongoDB Atlas **M10+** dedicated replica set (M0 shared clusters throttle connections well below 1,000 concurrent VUs).
- **Redis**: Managed Redis 7 (≥1 GB RAM) for distributed rate limiting, AI response caching, and BullMQ queues.
- **Rate Limits**: Raise `RATE_LIMIT_GENERAL_MAX` appropriately during synthetic single-IP load tests, or distribute load across multiple source IPs.

## Running the Progressive Test (100 → 250 → 500 → 1,000 VUs)
```powershell
k6 run -e BASE_URL=http://localhost:3001 -e TEST_EMAIL=loadtest@example.com -e TEST_PASSWORD=LoadTestPassword123! load-tests/k6-load-test.js
```

## Metrics to Collect
- Average, p95, and p99 HTTP latency (`http_req_duration`)
- Requests per second (`http_reqs`)
- Error rate (`http_req_failed`, `custom_error_rate`)
- MongoDB active connections & CPU/RAM
- Redis memory & ops/sec
- BullMQ queue depth & job processing time (`ai-tasks`, `notifications`)
