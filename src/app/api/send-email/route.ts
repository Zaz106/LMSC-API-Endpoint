import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import fs from "fs";
import path from "path";

// ─── Resend client ────────────────────────────────────────────────────────────
const resend = new Resend(process.env.RESEND_API_KEY);

// ─── CORS headers ─────────────────────────────────────────────────────────────
// Restrict to your production frontend domain in production for tighter security.
const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

// ─── Template renderer ────────────────────────────────────────────────────────
// Replaces all {{key}} occurrences with the corresponding value.
function renderTemplate(
  template: string,
  vars: Record<string, string>,
): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? "");
}

// ─── OPTIONS — preflight ──────────────────────────────────────────────────────
export async function OPTIONS(): Promise<NextResponse> {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

// ─── POST — send email ────────────────────────────────────────────────────────
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    // ── Parse body ─────────────────────────────────────────────────────────
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON body." },
        { status: 400, headers: CORS_HEADERS },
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
    } = body as Record<string, string>;

    // ── Validation ─────────────────────────────────────────────────────────
    if (!firstName?.trim() || !lastName?.trim() || !email?.trim() || !message?.trim()) {
      return NextResponse.json(
        { error: "firstName, lastName, email and message are required." },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRe.test(email.trim())) {
      return NextResponse.json(
        { error: "Invalid email address." },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    // ── Load HTML templates ────────────────────────────────────────────────
    const emailsDir = path.join(process.cwd(), "src", "emails");
    const internalTemplate = fs.readFileSync(
      path.join(emailsDir, "internal-notification.html"),
      "utf-8",
    );
    const confirmationTemplate = fs.readFileSync(
      path.join(emailsDir, "client-confirmation.html"),
      "utf-8",
    );

    // ── Build template variables ───────────────────────────────────────────
    const submittedAt = new Date().toLocaleString("en-ZA", {
      timeZone: "Africa/Johannesburg",
      dateStyle: "medium",
      timeStyle: "short",
    });

    const templateVars: Record<string, string> = {
      firstName:   firstName.trim(),
      lastName:    lastName.trim(),
      email:       email.trim(),
      phone:       phone?.trim()       || "Not provided",
      province:    province?.trim()    || "Not provided",
      enquiryType: enquiryType?.trim() || "General Enquiry",
      message:     message.trim(),
      submittedAt,
    };

    const internalHtml     = renderTemplate(internalTemplate,     templateVars);
    const confirmationHtml = renderTemplate(confirmationTemplate, templateVars);

    // ── Send emails ────────────────────────────────────────────────────────
    const fromEmail = process.env.FROM_EMAIL ?? "LMSC <no-reply@lmsc.co.za>";
    const toEmail   = process.env.TO_EMAIL   ?? "";

    await Promise.all([
      // Internal notification to the business
      resend.emails.send({
        from:    fromEmail,
        to:      toEmail,
        replyTo: email.trim(),
        subject: `New Enquiry — ${templateVars.firstName} ${templateVars.lastName}`,
        html:    internalHtml,
      }),
      // Confirmation email to the enquirer
      resend.emails.send({
        from:    fromEmail,
        to:      email.trim(),
        subject: "We've Received Your Enquiry — Lekanka MSC",
        html:    confirmationHtml,
      }),
    ]);

    return NextResponse.json(
      { success: true },
      { status: 200, headers: CORS_HEADERS },
    );
  } catch (err) {
    console.error("[send-email]", err);
    return NextResponse.json(
      { error: "Failed to send email. Please try again later." },
      { status: 500, headers: CORS_HEADERS },
    );
  }
}
