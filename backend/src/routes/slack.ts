import { Router } from "express";
import { prisma } from "../db";
import { config } from "../config";
import { buildSlackAuthUrl, exchangeSlackCode, readSlackState } from "../slack";

export const slackApiRouter = Router();
export const slackCallbackRouter = Router();

slackApiRouter.get("/connect", (_req, res) => {
  res.json({ url: buildSlackAuthUrl(res.locals.userId) });
});

slackApiRouter.get("/status", async (_req, res) => {
  const connection = await prisma.slackConnection.findUnique({
    where: { userId: res.locals.userId },
    select: { teamName: true },
  });
  res.json({ connected: !!connection, teamName: connection?.teamName ?? null });
});

slackApiRouter.delete("/", async (_req, res) => {
  await prisma.slackConnection.deleteMany({ where: { userId: res.locals.userId } });
  res.json({ ok: true });
});

slackCallbackRouter.get("/callback", async (req, res) => {
  const { code, state } = req.query;
  const back = (result: string) => res.redirect(`${config.frontendUrl}/dashboard?slack=${result}`);

  if (typeof code !== "string" || typeof state !== "string") {
    back("error");
    return;
  }
  const userId = readSlackState(state);
  if (!userId) {
    back("error");
    return;
  }

  try {
    const { accessToken, channelId, teamName } = await exchangeSlackCode(code);
    await prisma.slackConnection.upsert({
      where: { userId },
      update: { accessToken, channelId, teamName },
      create: { userId, accessToken, channelId, teamName },
    });
    back("connected");
  } catch (err) {
    console.error("[slack] callback failed", err);
    back("error");
  }
});