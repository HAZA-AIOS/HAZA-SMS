import type { D1Database } from "@cloudflare/workers-types";
/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";

import { processAllCampusEmail } from "../lib/email-campus-dispatch";

interface Env {
  EMAIL_API_KEY?: string;
    LIVE_CLASSES_ENCRYPTION_KEY?: string;
  EMAIL_CREDENTIAL_ENCRYPTION_KEY?: string;
  CAMPUS_COMMUNICATION_CREDENTIAL_KEY?: string;
  EMAIL_SENDER_DOMAIN?: string;
  EMAIL_SENDER_ORGANIZATION_ID?: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
  DB: D1Database;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    const response = await handler.fetch(request, env, ctx);
    // Respond to the original transaction first; email failures never roll back school records.
    if (response.ok && request.method !== "GET" && env.EMAIL_SENDER_ORGANIZATION_ID &&
        ["/api/fees", "/api/payroll", "/api/homework-assignments", "/api/learning/activities"].includes(url.pathname)) {
      ctx.waitUntil(processAllCampusEmail(env, env.EMAIL_SENDER_ORGANIZATION_ID).catch(() => undefined));
    }
    const headers = new Headers(response.headers);
    headers.set("x-content-type-options", "nosniff");
    headers.set("x-frame-options", "DENY");
    headers.set("referrer-policy", "strict-origin-when-cross-origin");
    headers.set("permissions-policy", "camera=(self), microphone=(self), geolocation=(self)");
    headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};

export default worker;
