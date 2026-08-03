/**
 * MongoDB / Mongoose Connection
 */

import mongoose from "mongoose";
import { createLogger } from "../lib/logger.js";

const logger = createLogger("mongoose");

let isConnected = false;
let listenersAttached = false;

export async function connectMongoDB() {
  if (isConnected) return;

  const uri =
    process.env.MONGODB_URI || "mongodb://localhost:27017/wa-scheduler";

  if (!listenersAttached) {
    listenersAttached = true;
    mongoose.connection.on("connected", () => {
      isConnected = true;
      logger.info("MongoDB connected");
    });
    mongoose.connection.on("error", (err) =>
      logger.error({ err }, "MongoDB error"),
    );
    mongoose.connection.on("disconnected", () => {
      isConnected = false;
      logger.warn("MongoDB disconnected");
    });
  }

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
  });
}

export function getMongooseConnection() {
  return mongoose.connection;
}
