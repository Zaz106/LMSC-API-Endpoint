import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Ensure the HTML email templates are bundled with the serverless function
  // when deployed to Vercel (files not imported via require/import must be
  // explicitly included for outputFileTracing).
  outputFileTracingIncludes: {
    "/api/send-email": ["./src/emails/**"],
  },
};

export default nextConfig;
