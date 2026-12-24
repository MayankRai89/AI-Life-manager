import "dotenv/config";
import app from "./src/app.js";
import { validateStartupEnv } from "./src/config/env.js";
import { connectDB, disconnectDB } from "./src/config/mongodb.js";
import { connectRedis, closeRedis } from "./src/config/redis.js";
import { closeQueues } from "./src/queues/aiQueue.js";
import logger from "./src/utils/logger.js";

let server = null;

async function bootstrap() {
  const config = validateStartupEnv();

  // Connect to MongoDB BEFORE accepting HTTP traffic
  await connectDB();

  // Connect optional Redis for distributed rate limits, caching & BullMQ queues
  await connectRedis();

  server = app.listen(config.port, () => {
    logger.info(
      `Server running on PORT: ${config.port} (env: ${config.nodeEnv}, aiMode: ${config.aiMode})`
    );
  });
}

const gracefulShutdown = (signal) => {
  logger.warn(`Received ${signal}. Shutting down server gracefully...`);
  const finalize = async () => {
    try {
      await closeQueues();
      await closeRedis();
      await disconnectDB();
    } catch (err) {
      logger.error(`Error during graceful shutdown: ${err.message}`);
    }
    process.exit(0);
  };

  if (server) {
    server.close(finalize);
  } else {
    finalize();
  }
};

process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));

process.on("unhandledRejection", (err) => {
  logger.error(`Unhandled Rejection: ${err?.message || err}`, err);
  gracefulShutdown("unhandledRejection");
});

bootstrap().catch((err) => {
  logger.error(`Fatal startup error: ${err.message}`);
  process.exit(1);
});
