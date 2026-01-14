import { initDatabase } from "./index.js";
import { runSeeds } from "./seed.js";

initDatabase()
  .then(async () => {
    console.log("Database initialized successfully");

    await runSeeds().then(() => {
      console.log("Database seeded successfully");
      process.exit(0);
    });
  })
  .catch((error) => {
    console.error("Failed to initialize database:", error);
    process.exit(1);
  });
