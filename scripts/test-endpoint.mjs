#!/usr/bin/env node
// Run with:  node scripts/test-endpoint.mjs
// Requires the dev server to be running: npm run dev

const BASE_URL = process.env.API_URL ?? "http://localhost:3000";
const ENDPOINT = `${BASE_URL}/api/send-email`;

// ─── Test cases ───────────────────────────────────────────────────────────────
const tests = [
  {
    label: "✅  Valid submission",
    body: {
      firstName:   "Test",
      lastName:    "User",
      email:       "test@example.com",
      phone:       "+27 82 000 0000",
      province:    "Gauteng",
      enquiryType: "General Enquiry",
      message:     "This is a test message sent from the local test script.",
    },
    expectStatus: 200,
  },
  {
    label: "❌  Missing required fields",
    body: { email: "test@example.com" },
    expectStatus: 400,
  },
  {
    label: "❌  Invalid email format",
    body: {
      firstName: "Bad",
      lastName:  "Email",
      email:     "not-an-email",
      message:   "Hello",
    },
    expectStatus: 400,
  },
];

// ─── Runner ───────────────────────────────────────────────────────────────────
async function run() {
  console.log(`\nTesting endpoint: ${ENDPOINT}\n${"─".repeat(50)}`);

  let passed = 0;
  let failed = 0;

  for (const test of tests) {
    process.stdout.write(`${test.label} ... `);

    try {
      const res = await fetch(ENDPOINT, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify(test.body),
      });

      const data = await res.json().catch(() => null);

      if (res.status === test.expectStatus) {
        console.log(`PASS  (${res.status})`);
        if (data) console.log("      Response:", JSON.stringify(data));
        passed++;
      } else {
        console.log(`FAIL  (expected ${test.expectStatus}, got ${res.status})`);
        if (data) console.log("      Response:", JSON.stringify(data));
        failed++;
      }
    } catch (err) {
      console.log(`ERROR — is the dev server running? (npm run dev)`);
      console.log(`        ${err.message}`);
      failed++;
    }
  }

  console.log(`\n${"─".repeat(50)}`);
  console.log(`Results: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

run();
