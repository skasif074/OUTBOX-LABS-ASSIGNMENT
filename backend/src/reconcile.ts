import { prisma } from "./db";
import { config } from "./config";
import { emailQueue, scheduleEmail } from "./queue";

export async function reconcile() {
  const staleBefore = new Date(Date.now() - config.worker.staleProcessingMs);

  const recovered = await prisma.email.updateMany({
    where: { status: "PROCESSING", updatedAt: { lt: staleBefore } },
    data: { status: "SCHEDULED" },
  });

  const pending = await prisma.email.findMany({
    where: { status: "SCHEDULED" },
    select: { id: true, scheduledAt: true },
  });

  let requeued = 0;
  for (const email of pending) {
    const job = await emailQueue.getJob(email.id);
    if (job) {
      const state = await job.getState();
      if (state !== "completed" && state !== "failed") continue;
      await job.remove();
    }
    await scheduleEmail(email.id, email.scheduledAt);
    requeued++;
  }

  return { recovered: recovered.count, requeued };
}