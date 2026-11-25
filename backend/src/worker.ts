import { Worker, Job, DelayedError } from "bullmq";
import nodemailer, { Transporter } from "nodemailer";
import { prisma } from "./db";
import { redis } from "./redis";
import { config } from "./config";
import { EMAIL_QUEUE } from "./queue";
import { tryConsume, release } from "./rateLimiter";
import { reconcile } from "./reconcile";
import { indexEmail } from "./search";
import { notifyRateLimit } from "./slack";

const transporters = new Map<string, Transporter>();

function getTransporter(sender: {
  id: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
}): Transporter {
  let t = transporters.get(sender.id);
  if (!t) {
    t = nodemailer.createTransport({
      host: sender.smtpHost,
      port: sender.smtpPort,
      secure: false,
      auth: { user: sender.smtpUser, pass: sender.smtpPass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    transporters.set(sender.id, t);
  }
  return t;
}

async function processEmail(job: Job<{ emailId: string }>, token?: string) {
  const { emailId } = job.data;
  const isFinalAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);

  const current = await prisma.email.findUnique({
    where: { id: emailId },
    select: { senderId: true, userId: true, status: true, sender: { select: { fromEmail: true } } },
  });
  if (!current || current.status !== "SCHEDULED") {
    console.log(`[skip] ${emailId} already handled`);
    return;
  }

  const slot = await tryConsume(current.senderId);
  if (!slot.allowed) {
    await job.moveToDelayed(slot.retryAt, token);
    console.log(
      `[rate-limit] sender ${current.senderId} full, ${emailId} moved to ${new Date(slot.retryAt).toISOString()}`
    );
    await notifyRateLimit({
      userId: current.userId,
      senderId: current.senderId,
      senderEmail: current.sender.fromEmail,
      limit: config.worker.maxEmailsPerHourPerSender,
      retryAt: slot.retryAt,
    });
    throw new DelayedError();
  }

  const claim = await prisma.email.updateMany({
    where: { id: emailId, status: "SCHEDULED" },
    data: { status: "PROCESSING" },
  });
  if (claim.count === 0) {
    await release(slot.key);
    console.log(`[skip] ${emailId} already handled`);
    return;
  }

  const email = await prisma.email.findUniqueOrThrow({
    where: { id: emailId },
    include: { sender: true, user: true },
  });

  console.log(`[sending] ${emailId} via ${email.sender.fromEmail}`);

  try {
    const info = await getTransporter(email.sender).sendMail({
      from: `"${email.user.name}" <${email.user.email}>`,
      to: email.toEmail,
      subject: email.subject,
      html: email.body,
    });

    const updated = await prisma.email.update({
      where: { id: emailId },
      data: { status: "SENT", sentAt: new Date(), error: null },
    });
    await indexEmail(updated);
    console.log(`[sent] ${emailId} -> ${email.toEmail}`);
    console.log(`       preview: ${nodemailer.getTestMessageUrl(info)}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const updated = await prisma.email.update({
      where: { id: emailId },
      data: {
        status: isFinalAttempt ? "FAILED" : "SCHEDULED",
        error: message,
      },
    });
    await indexEmail(updated);
    throw err;
  }
}

const worker = new Worker(EMAIL_QUEUE, processEmail, {
  connection: redis,
  concurrency: config.worker.concurrency,
  limiter: { max: 1, duration: config.worker.minDelayMs },
});

worker.on("failed", (job, err) =>
  console.error(`[fail] ${job?.id} attempt ${job?.attemptsMade}: ${err.message}`)
);

console.log(
  `Worker started. concurrency=${config.worker.concurrency}, minDelay=${config.worker.minDelayMs}ms, maxPerHour=${config.worker.maxEmailsPerHourPerSender}`
);

reconcile()
  .then((r) => console.log(`Reconcile done: recovered=${r.recovered}, requeued=${r.requeued}`))
  .catch((err) => console.error("Reconcile failed", err));

async function shutdown() {
  console.log("Shutting down worker...");
  await worker.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);