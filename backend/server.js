import "dotenv/config";
import mongoose from "mongoose";
import app from "./src/app.js";
import { connectDB } from "./src/config/mongodb.js";
import logger from "./src/utils/logger.js";

const PORT = process.env.PORT || 3000;

// Connect to MongoDB & Start Server
connectDB();

const server = app.listen(PORT, () => {
  logger.info(`Server running on PORT: ${PORT}`);
});

// Handle graceful shutdown (SIGINT for terminal, SIGTERM for Docker/Kubernetes)
const gracefulShutdown = (signal) => {
  logger.warn(`Received ${signal}. Shutting down server gracefully...`);
  server.close(async () => {
    logger.info("HTTP server closed.");
    try {
      await mongoose.disconnect();
      logger.info("MongoDB connection closed.");
    } catch (err) {
      logger.error(`Error closing MongoDB connection: ${err.message}`);
    }
    process.exit(0);
  });
};

process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));

process.on("unhandledRejection", (err) => {
  logger.error(`Unhandled Rejection: ${err.message}`, err);
  server.close(() => process.exit(1));
});
