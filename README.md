# LMSC Email API

A minimal, production-ready **Next.js App Router** project deployed on Vercel as a **serverless email API** for the Lekanka MSC static website.

No frontend. API only.

---

## Stack

- **Next.js** (App Router) — serverless runtime
- **TypeScript**
- **Resend** — transactional email delivery

---

## Endpoint

```
POST /api/send-email
```

Accepts a JSON body, validates all fields, sends an internal notification to the business and a confirmation email to the enquirer.

### Request body

| Field | Type | Required | Max length |
|---|---|---|---|
| `firstName` | string | ✅ | 100 |
| `lastName` | string | — | 100 |
| `email` | string | ✅ | 254 |
| `phone` | string | — | 30 |
| `province` | string | — | 100 |
| `enquiryType` | string | — | 100 |
| `message` | string | ✅ | 5000 |
| `_honeypot` | string | — | leave empty |

`enquiryType` is whitelisted — any value not in the allowed list falls back to `"General Enquiry"`. Update `ALLOWED_ENQUIRY_TYPES` in `route.ts` to match your form options.

### Responses

| Status | Body |
|---|---|
| `200` | `{ "success": true }` |
| `400` | `{ "error": "reason" }` |
| `403` | `{ "error": "Forbidden." }` |
| `500` | `{ "error": "Failed to send email. Please try again later." }` |

---

## Project structure

```
src/
  app/
    api/
      send-email/
        route.ts        # API handler
    emails/
      client-confirmation.html    # Confirmation email sent to the enquirer
      internal-notification.html  # Notification email sent to the business
```

---

## Environment variables

Create a `.env.local` file in the project root:

```env
RESEND_API_KEY=re_...
FROM_EMAIL=Lekanka MSC <noreply@yourdomain.com>
BUSINESS_EMAIL=info@lekankamsc.co.za
```

> The `FROM_EMAIL` domain must be verified in your [Resend dashboard](https://resend.com/domains).

All three variables are required — the server throws at cold-start if any are missing.

---

## Local development

```bash
npm install
npm run dev
```

Test the endpoint:

```bash
curl -X POST http://localhost:3000/api/send-email \
  -H "Content-Type: application/json" \
  -d '{
    "firstName": "Jane",
    "email": "jane@example.com",
    "message": "Hello, I have an enquiry.",
    "_honeypot": ""
  }'
```

---

## Deploy to Vercel

1. Push to GitHub.
2. Import the repo at [vercel.com/new](https://vercel.com/new) — framework auto-detected as Next.js.
3. Add environment variables under **Project → Settings → Environment Variables**:
   - `RESEND_API_KEY`
   - `FROM_EMAIL`
   - `BUSINESS_EMAIL`
4. Deploy. The API is live at `https://<your-project>.vercel.app/api/send-email`.

---

## Security

- CORS locked to `lekankamsc.co.za` — requests from other browser origins receive `403`
- All user input HTML-escaped before template injection (XSS prevention)
- Field length limits enforced server-side
- `enquiryType` whitelisted
- Phone field stripped of non-numeric characters
- Honeypot field silently accepts bot submissions
- Security headers on every response (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`).
