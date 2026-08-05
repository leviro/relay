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

  // `strictQuery` has flipped default between Mongoose majors, so leaving it
  // implicit means filters behave differently after an upgrade. `false` is the
  // current default and what this codebase's queries already assume.
  mongoose.set("strictQuery", false);

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
    // One pool per process, sized for the API's request concurrency; the
    // worker uses far less but the ceiling costs nothing when idle.
    maxPoolSize: 20,
    // Mongoose rebuilds every declared index on boot. That is what a
    // self-hosted install wants — there is no migration step to create them
    // otherwise — but on a large collection it can spike CPU, so an operator
    // who manages indexes themselves can turn it off.
    autoIndex: process.env.MONGO_AUTO_INDEX !== "false",
  });
}

export function getMongooseConnection() {
  return mongoose.connection;
}
