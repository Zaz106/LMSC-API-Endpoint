import { NextRequest, NextResponse } from "next/server";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { Resend } from "resend";
import fs from "fs";
import path from "path";

// ─── Env validation (fail fast at cold start) ─────────────────────────────────
const REQUIRED_ENV = ["RESEND_API_KEY", "FROM_EMAIL", "TO_EMAIL"] as const;
for (const key of REQUIRED_ENV) {
  if (!process.env[key]) {
    throw new Error(`[send-email] Missing required environment variable: ${key}`);
  }
}

// ─── Resend client ────────────────────────────────────────────────────────────
const resend = new Resend(process.env.RESEND_API_KEY);

// ─── Rate limiter — 5 submissions per IP per hour ─────────────────────────────
// Requires UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN env vars.
// If they are absent (e.g. local dev without Redis), rate limiting is skipped.
const ratelimit =
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? new Ratelimit({
        redis: Redis.fromEnv(),
        limiter: Ratelimit.slidingWindow(5, "1 h"),
        analytics: false,
      })
    : null;

// ─── CORS ─────────────────────────────────────────────────────────────────────
// Always allows localhost:3000 for local dev.
// Add production domain(s) via the ALLOWED_ORIGINS env var (comma-separated).
const ALLOWED_ORIGINS = new Set([
  "http://localhost:3000",
  ...(process.env.ALLOWED_ORIGINS?.split(",").map((o) => o.trim()).filter(Boolean) ?? []),
]);

function corsHeaders(origin: string | null): Record<string, string> {
  const allowed = origin && ALLOWED_ORIGINS.has(origin) ? origin : "";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

// ─── HTML escaping ────────────────────────────────────────────────────────────
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// ─── Template renderer ────────────────────────────────────────────────────────
function renderTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? "");
}

// ─── Field length limits ──────────────────────────────────────────────────────
const FIELD_LIMITS: Record<string, number> = {
  firstName:   100,
  lastName:    100,
  email:       254,
  phone:        30,
  province:    100,
  enquiryType: 100,
  message:    2000,
};

// ─── OPTIONS — preflight ──────────────────────────────────────────────────────
export async function OPTIONS(request: NextRequest): Promise<NextResponse> {
  const origin = request.headers.get("origin");
  return new NextResponse(null, { status: 204, headers: corsHeaders(origin) });
}

// ─── POST — send email ────────────────────────────────────────────────────────
export async function POST(request: NextRequest): Promise<NextResponse> {
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin);

  // ── Content-Type check ────────────────────────────────────────────────────
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return NextResponse.json(
      { error: "Content-Type must be application/json." },
      { status: 415, headers },
    );
  }

  // ── Rate limiting ──────────────────────────────────────────────────────────
  if (ratelimit) {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    const { success } = await ratelimit.limit(ip);
    if (!success) {
      return NextResponse.json(
        { error: "Too many requests. Please try again later." },
        { status: 429, headers },
      );
    }
  }

  // ── Parse body ─────────────────────────────────────────────────────────────
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers },
    );
  }

  const {
    firstName,
    lastName,
    email,
    phone,
    province,
    enquiryType,
    message,
    _honeypot,
  } = body as Record<string, string>;

  // ── Honeypot check ─────────────────────────────────────────────────────────
  if (_honeypot) {
    return NextResponse.json({ success: true }, { status: 200, headers });
  }

  // ── Required field validation ──────────────────────────────────────────────
  if (!firstName?.trim() || !lastName?.trim() || !email?.trim() || !message?.trim()) {
    return NextResponse.json(
      { error: "firstName, lastName, email and message are required." },
      { status: 400, headers },
    );
  }

  // ── Email format ───────────────────────────────────────────────────────────
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRe.test(email.trim())) {
    return NextResponse.json(
      { error: "Invalid email address." },
      { status: 400, headers },
    );
  }

  // ── Sanitised field values ─────────────────────────────────────────────────
  const fields = {
    firstName:   firstName.trim(),
    lastName:    lastName.trim(),
    email:       email.trim(),
    phone:       phone?.trim()       || "Not provided",
    province:    province?.trim()    || "Not provided",
    enquiryType: enquiryType?.trim() || "General Enquiry",
    message:     message.trim(),
  };

  // ── Field length validation ────────────────────────────────────────────────
  for (const [field, value] of Object.entries(fields)) {
    const limit = FIELD_LIMITS[field];
    if (limit && value.length > limit) {
      return NextResponse.json(
        { error: `${field} must be ${limit} characters or fewer.` },
        { status: 400, headers },
      );
    }
  }

  // ── Load HTML templates ────────────────────────────────────────────────────
  const emailsDir = path.join(process.cwd(), "src", "emails");
  const internalTemplate = fs.readFileSync(
    path.join(emailsDir, "internal-notification.html"),
    "utf-8",
  );
  const confirmationTemplate = fs.readFileSync(
    path.join(emailsDir, "client-confirmation.html"),
    "utf-8",
  );

  // ── Build escaped template variables ──────────────────────────────────────
  const submittedAt = new Date().toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    dateStyle: "medium",
    timeStyle: "short",
  });

  const templateVars: Record<string, string> = {
    firstName:   escapeHtml(fields.firstName),
    lastName:    escapeHtml(fields.lastName),
    email:       escapeHtml(fields.email),
    phone:       escapeHtml(fields.phone),
    province:    escapeHtml(fields.province),
    enquiryType: escapeHtml(fields.enquiryType),
    message:     escapeHtml(fields.message),
    submittedAt,
  };

  const internalHtml     = renderTemplate(internalTemplate,     templateVars);
  const confirmationHtml = renderTemplate(confirmationTemplate, templateVars);

  // ── Send emails ────────────────────────────────────────────────────────────
  try {
    await Promise.all([
      resend.emails.send({
        from:    process.env.FROM_EMAIL!,
        to:      process.env.TO_EMAIL!,
        replyTo: fields.email,
        subject: `New Enquiry — ${fields.firstName} ${fields.lastName}`,
        html:    internalHtml,
      }),
      resend.emails.send({
        from:    process.env.FROM_EMAIL!,
        to:      fields.email,
        subject: "We've Received Your Enquiry — Lekanka MSC",
        html:    confirmationHtml,
      }),
    ]);
  } catch (err) {
    console.error("[send-email] Resend error:", err);
    return NextResponse.json(
      { error: "Failed to send email. Please try again later." },
      { status: 500, headers },
    );
  }

  return NextResponse.json({ success: true }, { status: 200, headers });
}

