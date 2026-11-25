import { prisma } from "./db";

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

export async function ensureSenders(userId: string, count = 3) {
  const existing = await prisma.sender.count({ where: { userId } });
  for (let i = existing; i < count; i++) {
    const acc = await createEtherealAccount();
    await prisma.sender.create({
      data: {
        userId,
        fromEmail: acc.user,
        smtpHost: acc.smtp.host,
        smtpPort: acc.smtp.port,
        smtpUser: acc.user,
        smtpPass: acc.pass,
      },
    });
  }
}