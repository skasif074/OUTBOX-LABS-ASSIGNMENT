import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { ExpressAdapter } from "@bull-board/express";
import { config } from "./config";
import { emailQueue } from "./queue";
import { requireAuth } from "./middleware/auth";
import { authRouter } from "./routes/auth";
import { emailsRouter } from "./routes/emails";
import { slackApiRouter, slackCallbackRouter } from "./routes/slack";
import { ensureIndex } from "./search";

const app = express();
app.set("trust proxy", 1);
app.use(cors({ origin: config.frontendUrl, credentials: true }));
app.use(express.json());
app.use(cookieParser());

const boardAdapter = new ExpressAdapter();
boardAdapter.setBasePath("/admin/queues");
createBullBoard({ queues: [new BullMQAdapter(emailQueue)], serverAdapter: boardAdapter });
app.use("/admin/queues", boardAdapter.getRouter());

app.get("/health", (_req, res) => res.json({ ok: true }));
app.use("/auth", authRouter);
app.use("/slack", slackCallbackRouter);
app.use("/api/slack", requireAuth, slackApiRouter);
app.use("/api", requireAuth, emailsRouter);

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});

ensureIndex()
  .catch((err) => console.error("[search] ensureIndex failed", err))
  .finally(() => {
    app.listen(config.port, () => {
      console.log(`API running on http://localhost:${config.port}`);
      if (process.env.RUN_WORKER === "true") {
        import("./worker.js").catch((err) => console.error("[worker] failed to start", err));
      }
    });
  });