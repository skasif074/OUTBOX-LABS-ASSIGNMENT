import { prisma } from "../db";
import { redis } from "../redis";
import { emailQueue, scheduleEmail } from "../queue";

const COUNT = Number(process.argv[2] ?? 3);
const DELAY_SECONDS = Number(process.argv[3] ?? 15);

async function main() {
  const sender = await prisma.sender.findFirstOrThrow();

  for (let i = 1; i <= COUNT; i++) {
    const scheduledAt = new Date(Date.now() + DELAY_SECONDS * 1000);
    const email = await prisma.email.create({
      data: {
        userId: sender.userId,
        senderId: sender.id,
        toEmail: `test${i}@example.com`,
        subject: `Test email ${i}`,
        body: `<p>Hello from test email ${i}</p>`,
        scheduledAt,
      },
    });
    await scheduleEmail(email.id, scheduledAt);
    console.log(`Scheduled ${email.id} for ${scheduledAt.toISOString()}`);
  }

  await emailQueue.close();
  await prisma.$disconnect();
  redis.disconnect();
}

main();