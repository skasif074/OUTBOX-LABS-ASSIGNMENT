import { prisma } from "../db";
import { scheduleEmail } from "../queue";
import { indexEmail } from "../search";

async function main() {
  const total = Number(process.argv[2] ?? 1000);
  const delaySeconds = Number(process.argv[3] ?? 60);

  const user = await prisma.user.findUnique({ where: { email: "skasifx86@gmail.com" } });
  if (!user) throw new Error("User not found");

  const senders = await prisma.sender.findMany({ where: { userId: user.id } });
  if (senders.length === 0) throw new Error("No senders found");

  const scheduledAt = new Date(Date.now() + delaySeconds * 1000);
  const started = Date.now();

  for (let i = 0; i < total; i += 50) {
    const batch = Array.from({ length: Math.min(50, total - i) }, (_, k) => i + k);
    await Promise.all(
      batch.map(async (n) => {
        const s = senders[n % senders.length];
        const email = await prisma.email.create({
          data: {
            userId: s.userId,
            senderId: s.id,
            toEmail: `load${n}@example.com`,
            subject: `Load test ${n}`,
            body: `<p>Load test email ${n}</p>`,
            scheduledAt,
          },
        });
        await scheduleEmail(email.id, email.scheduledAt);
        await indexEmail(email);
      })
    );
  }

  console.log(`Scheduled ${total} emails across ${senders.length} senders in ${Date.now() - started} ms`);
  console.log(`All due at ${scheduledAt.toISOString()}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});