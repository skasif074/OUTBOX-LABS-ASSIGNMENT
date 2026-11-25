import { Router } from "express";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { config } from "../config";
import { prisma } from "../db";
import { ensureSenders } from "../ethereal";
import { requireAuth } from "../middleware/auth";

export const authRouter = Router();

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const crossSite = config.frontendUrl.startsWith("https://");
const sessionCookie = {
  httpOnly: true,
  secure: crossSite,
  sameSite: (crossSite ? "none" : "lax") as "none" | "lax",
};

authRouter.get("/google", (_req, res) => {
  const state = crypto.randomBytes(16).toString("hex");
  res.cookie("oauth_state", state, { httpOnly: true, sameSite: "lax", maxAge: 10 * 60 * 1000 });
  const params = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: config.google.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
});

authRouter.get("/google/callback", async (req, res) => {
  const { code, state } = req.query;
  const fail = () => res.redirect(`${config.frontendUrl}/login?error=auth_failed`);

  if (typeof code !== "string" || typeof state !== "string" || state !== req.cookies?.oauth_state) {
    fail();
    return;
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: config.google.clientId,
        client_secret: config.google.clientSecret,
        redirect_uri: config.google.redirectUri,
        grant_type: "authorization_code",
      }),
    });
    if (!tokenRes.ok) throw new Error("Token exchange failed");
    const { access_token } = (await tokenRes.json()) as { access_token: string };

    const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${access_token}` },
    });
    if (!infoRes.ok) throw new Error("Userinfo failed");
    const info = (await infoRes.json()) as {
      sub: string;
      email: string;
      name?: string;
      picture?: string;
    };

    const user = await prisma.user.upsert({
      where: { googleId: info.sub },
      update: { name: info.name ?? info.email, avatar: info.picture ?? null },
      create: {
        googleId: info.sub,
        email: info.email,
        name: info.name ?? info.email,
        avatar: info.picture ?? null,
      },
    });

    await ensureSenders(user.id);

    const token = jwt.sign({ userId: user.id }, config.jwtSecret, { expiresIn: "7d" });
    res.clearCookie("oauth_state");
    res.cookie("session", token, { ...sessionCookie, maxAge: SESSION_MS });
    res.redirect(`${config.frontendUrl}/dashboard`);
  } catch (err) {
    console.error("[auth] callback failed", err);
    fail();
  }
});

authRouter.get("/me", requireAuth, async (_req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: res.locals.userId },
    select: { id: true, name: true, email: true, avatar: true },
  });
  if (!user) {
    res.status(401).json({ error: "User not found" });
    return;
  }
  res.json(user);
});

authRouter.post("/logout", (_req, res) => {
  res.clearCookie("session", sessionCookie);
  res.json({ ok: true });
});