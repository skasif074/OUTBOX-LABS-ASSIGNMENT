import { prisma } from "../db";

const EMAIL = process.argv[2];
const COUNT = Number(process.argv[3] ?? 3);

type EtherealAccount = {
  status: string;
  user: string;
  pass: string;
  smtp: { host: string; port: number; secure: boolean };
};

async function createEtherealAccount(): Promise<EtherealAccount> {
  const res = await fetch("https://api.nodemailer.com/user", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requestor: "reachinbox-assignment", version: "1.0" }),
  });
  if (!res.ok) throw new Error(`Ethereal API failed: ${res.status}`);
  const acc = (await res.json()) as EtherealAccount;
  if (acc.status !== "success") throw new Error("Ethereal account creation failed");
  return acc;
}

async function main() {
  if (!EMAIL) {
    console.error("Usage: npx tsx src/scripts/sender.ts <google-email> [count]");
    process.exit(1);
  }

  const user = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (!user) {
    console.error(`No user with email ${EMAIL}. Log in with Google once first.`);
    process.exit(1);
  }

  for (let i = 0; i < COUNT; i++) {
    const acc = await createEtherealAccount();
    const sender = await prisma.sender.create({
      data: {
        userId: user.id,
        fromEmail: acc.user,
        smtpHost: acc.smtp.host,
        smtpPort: acc.smtp.port,
        smtpUser: acc.user,
        smtpPass: acc.pass,
      },
    });
    console.log(`Sender ${i + 1}: ${sender.fromEmail}`);
  }

  await prisma.$disconnect();
}

main();