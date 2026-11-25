import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { scheduleEmail } from "../queue";
import { indexEmail, searchEmails } from "../search";
import { redis } from "../redis";
import { limitKey } from "../rateLimiter";

export const emailsRouter = Router();

const createEmailSchema = z.object({
  senderId: z.string().min(1),
  toEmail: z.string().email(),
  subject: z.string().min(1).max(255),
  body: z.string().min(1),
  scheduledAt: z.coerce.date(),
});

emailsRouter.get("/senders", async (_req, res) => {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: res.locals.userId },
    select: { email: true },
  });
  const senders = await prisma.sender.findMany({
    where: { userId: res.locals.userId },
    orderBy: { createdAt: "asc" },
    select: { id: true, fromEmail: true },
  });
  res.json(
    senders.map((s, i) => ({
      id: s.id,
      fromEmail: s.fromEmail,
      label: `${user.email} (sender ${i + 1})`,
    }))
  );
});

emailsRouter.post("/emails", async (req, res) => {
  const parsed = createEmailSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request", issues: parsed.error.issues });
    return;
  }
  const data = parsed.data;

  const sender = await prisma.sender.findFirst({
    where: { id: data.senderId, userId: res.locals.userId },
  });
  if (!sender) {
    res.status(400).json({ error: "Unknown sender" });
    return;
  }

  const email = await prisma.email.create({
    data: { ...data, userId: res.locals.userId },
  });

  try {
    await scheduleEmail(email.id, email.scheduledAt);
  } catch (err) {
    await prisma.email.update({
      where: { id: email.id },
      data: { status: "FAILED", error: "Could not schedule job" },
    });
    res.status(500).json({ error: "Could not schedule email" });
    return;
  }

  await indexEmail(email);

  res.status(201).json(email);
});

emailsRouter.get("/emails/search", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q : "";
  const results = await searchEmails(res.locals.userId, q);
  res.json(results);
});

emailsRouter.get("/emails/received", async (_req, res) => {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: res.locals.userId },
    select: { email: true },
  });
  const emails = await prisma.email.findMany({
    where: { toEmail: user.email, status: "SENT" },
    orderBy: { sentAt: "desc" },
    take: 200,
    select: {
      id: true,
      subject: true,
      body: true,
      sentAt: true,
      user: { select: { name: true, email: true } },
    },
  });
  res.json(
    emails.map((e) => ({
      id: e.id,
      subject: e.subject,
      body: e.body,
      sentAt: e.sentAt,
      fromName: e.user.name,
      fromEmail: e.user.email,
    }))
  );
});

emailsRouter.get("/emails/scheduled", async (_req, res) => {
  const emails = await prisma.email.findMany({
    where: { userId: res.locals.userId, status: { in: ["SCHEDULED", "PROCESSING"] } },
    orderBy: { scheduledAt: "asc" },
    select: { id: true, toEmail: true, subject: true, body: true, scheduledAt: true, status: true },
  });
  res.json(emails);
});

emailsRouter.get("/emails/sent", async (_req, res) => {
  const emails = await prisma.email.findMany({
    where: { userId: res.locals.userId, status: { in: ["SENT", "FAILED"] } },
    orderBy: { sentAt: "desc" },
    select: { id: true, toEmail: true, subject: true, body: true, sentAt: true, status: true, error: true },
  });
  res.json(emails);
});

const bulkSchema = z.object({
  senderId: z.string().min(1),
  subject: z.string().min(1).max(255),
  body: z.string().min(1),
  leads: z.array(z.string().email()).min(1).max(5000),
  startAt: z.coerce.date(),
  delaySeconds: z.number().min(0).max(86400),
  hourlyLimit: z.number().int().min(1).max(10000),
});

emailsRouter.post("/emails/bulk", async (req, res) => {
  const parsed = bulkSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request", issues: parsed.error.issues });
    return;
  }
  const d = parsed.data;
  const userId = res.locals.userId;

  const sender = await prisma.sender.findFirst({ where: { id: d.senderId, userId } });
  if (!sender) {
    res.status(400).json({ error: "Unknown sender" });
    return;
  }

  const leads = Array.from(new Set(d.leads.map((l) => l.trim().toLowerCase())));
  const userSenders = await prisma.sender.findMany({ where: { userId }, select: { id: true } });
  for (const s of userSenders) await redis.set(limitKey(s.id), String(d.hourlyLimit));

  const startMs = Math.max(d.startAt.getTime(), Date.now());
  const stepMs = d.delaySeconds * 1000;
  let failed = 0;

  for (let i = 0; i < leads.length; i += 50) {
    const chunk = leads.slice(i, i + 50);
    await Promise.all(
      chunk.map(async (toEmail, k) => {
        try {
          const email = await prisma.email.create({
            data: {
              userId,
              senderId: d.senderId,
              toEmail,
              subject: d.subject,
              body: d.body,
              scheduledAt: new Date(startMs + (i + k) * stepMs),
            },
          });
          await scheduleEmail(email.id, email.scheduledAt);
          await indexEmail(email);
        } catch {
          failed++;
        }
      })
    );
  }

  res.status(201).json({
    scheduled: leads.length - failed,
    failed,
    firstAt: new Date(startMs),
    lastAt: new Date(startMs + (leads.length - 1) * stepMs),
  });
});