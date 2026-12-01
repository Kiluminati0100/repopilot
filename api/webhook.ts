import { createNodeMiddleware, createProbot } from "probot";
import app from "../src/index.js";

/**
 * Vercel serverless entry point.
 *
 * Vercel mounts every file in `api/` as a function at `/<filename>`, so this
 * becomes the webhook receiver at `https://<your-domain>/api/webhook`.
 *
 * `createProbot()` reads APP_ID, PRIVATE_KEY, and WEBHOOK_SECRET from the
 * environment (set them in Vercel Project Settings → Environment Variables,
 * marking PRIVATE_KEY and WEBHOOK_SECRET as Encrypted).
 *
 * `createNodeMiddleware` handles:
 *   - signature verification (using WEBHOOK_SECRET)
 *   - JWT auth + installation token exchange (using APP_ID + PRIVATE_KEY)
 *   - event routing to our `app` function in `src/index.ts`
 *
 * `webhooksPath` MUST match the URL path Vercel serves this file at, so
 * Probot's middleware knows which path to accept webhooks on.
 */
const probot = createProbot();

export default createNodeMiddleware(app, {
  probot,
  webhooksPath: "/api/webhook",
});
