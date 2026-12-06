import "dotenv/config";
import ConnectDB from "./db/index.js";
import { app } from "./app.js";
import { startAlertScheduler } from "./services/alertScheduler.service.js";
import { startPriceUpdateScheduler } from "./services/priceUpdateScheduler.service.js";

ConnectDB()
  .then(() => {
    // Start scheduled background jobs
    startAlertScheduler();
    startPriceUpdateScheduler();

    const port = process.env.PORT || 4000;
    app.listen(port, () => {
      console.log(`StoreNova server is running on port ${port}`);
    });
  })
  .catch((error) => console.error("Error connecting to MongoDB", error));
