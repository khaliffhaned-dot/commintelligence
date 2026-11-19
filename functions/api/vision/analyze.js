/**
 * commet — Vision Analysis API Endpoint
 * 
 * POST /api/vision/analyze
 * 
 * Replaces external Hunyuan API calls with native Workers AI.
 * Uses the existing `AI` binding on the commet Pages project.
 * 
 * Request body (JSON):
 * {
 *   "image": "https://example.com/photo.jpg",  // public URL or base64 data URI
 *   "mode": "caption" | "query" | "detect" | "point" | "deep" | "ai_check" | "full",
 *   "question": "What objects are in this image?",     // for "query" mode
 *   "target": "person",                                // for "detect" / "point" mode
 *   "systemPrompt": "You are a media analyst...",      // for "deep" mode
 *   "userPrompt": "Analyze this image...",             // for "deep" mode
 *   "options": {                                       // for "full" mode
 *     "includeCaption": true,
 *     "includeObjects": true,
 *     "includeAICheck": false,
 *     "customQuestion": null
 *   }
 * }
 * 
 * Response (JSON):
 * {
 *   "success": true,
 *   "result": { ... analysis data ... },
 *   "model": "@cf/moondream/moondream3.1-9B-A2B"
 * }
 */

import {
  captionImage,
  queryImage,
  detectObjects,
  pointObjects,
  deepAnalyze,
  detectAIGenerated,
  analyzeMedia,
} from "../../lib/vision.js";
import { audit } from "../../_lib/audit.js";
import { loadImage, ImageError } from "../../_lib/vision-models.js";

/** Where an image came from, for the audit log: the host of a URL, or "data-uri". Never the image, a data URI, or a URL's path or query. */
const imageSource = (image) => {
  if (String(image).startsWith("data:")) return "data-uri";
  try { return new URL(image).host; } catch { return "invalid-url"; }
};

// Rate limiting via KV (uses existing CACHE namespace binding)
const RATE_LIMIT_KEY_PREFIX = "vision_rl:";
const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute
const RATE_LIMIT_MAX = 30; // 30 requests per minute per IP

async function checkRateLimit(env, ip) {
  if (!env.CACHE) return true; // No KV binding? Skip rate limiting
  const key = RATE_LIMIT_KEY_PREFIX + ip;
  const now = Date.now();
  const data = await env.CACHE.get(key, "json");
  if (data && now - data.timestamp < RATE_LIMIT_WINDOW_MS) {
    if (data.count >= RATE_LIMIT_MAX) return false;
    await env.CACHE.put(key, JSON.stringify({ timestamp: data.timestamp, count: data.count + 1 }));
  } else {
    await env.CACHE.put(key, JSON.stringify({ timestamp: now, count: 1 }));
  }
  return true;
}

export const onRequestPost = async (context) => {
  const { request, env } = context;

  // --- Auth check (reuse existing CRON_SECRET or ADMIN_PASSCODE pattern) ---
  const authHeader = request.headers.get("Authorization");
  const expectedToken = env.CRON_SECRET || env.ADMIN_PASSCODE;
  if (expectedToken && authHeader !== `Bearer ${expectedToken}`) {
    // Allow through if no token is configured (dev mode)
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  // --- Rate limiting ---
  const clientIP = request.headers.get("CF-Connecting-IP") || "unknown";
  const allowed = await checkRateLimit(env, clientIP);
  if (!allowed) {
    return Response.json(
      { success: false, error: "Rate limit exceeded. Try again in a minute." },
      { status: 429 }
    );
  }

  // --- Parse request ---
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ success: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const { mode = "full", question, target, systemPrompt, userPrompt, options } = body;
  let { image } = body;

  if (!image || typeof image !== "string") {
    return Response.json(
      { success: false, error: "Missing required field: image (web address or base64 data URI of any image type)" },
      { status: 400 }
    );
  }

  // --- Load the image: any image type, from a web address or a data URI. The models receive the picture itself, never an address. ---
  const source = imageSource(image);
  let loaded;
  try {
    loaded = await loadImage(image);
  } catch (e) {
    if (e instanceof ImageError) return Response.json({ success: false, error: e.message }, { status: e.status });
    throw e;
  }
  image = loaded.dataUri;

  // --- Route to appropriate vision function ---
  try {
    let result;

    switch (mode) {
      case "caption":
        result = await captionImage(env, image, options?.length || "normal");
        break;

      case "query":
        if (!question) {
          return Response.json({ success: false, error: "Missing required field: question" }, { status: 400 });
        }
        result = await queryImage(env, image, question, options?.reasoning ?? true);
        break;

      case "detect":
        if (!target) {
          return Response.json({ success: false, error: "Missing required field: target" }, { status: 400 });
        }
        result = await detectObjects(env, image, target, options?.maxObjects || 50);
        break;

      case "point":
        if (!target) {
          return Response.json({ success: false, error: "Missing required field: target" }, { status: 400 });
        }
        result = await pointObjects(env, image, target);
        break;

      case "deep":
        if (!systemPrompt || !userPrompt) {
          return Response.json(
            { success: false, error: "Missing required fields: systemPrompt and userPrompt" },
            { status: 400 }
          );
        }
        result = await deepAnalyze(env, image, systemPrompt, userPrompt);
        break;

      case "ai_check":
        result = await detectAIGenerated(env, image);
        break;

      case "full":
      default:
        result = await analyzeMedia(env, image, options || {});
        break;
    }

    // --- Optionally store result in D1 for audit trail ---
    if (env.DB) {
      try {
        await env.DB.prepare(
          `INSERT INTO vision_analyses (id, org_id, image_source, mode, result, model, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            crypto.randomUUID(),
            null, // this endpoint is called by the platform's own machine caller, not on behalf of an organisation: a system record
            source, // where it came from (a host, or "data-uri"), never the image itself
            mode,
            JSON.stringify(result),
            (result.models || result.modelsUsed || (result.model ? [result.model] : ["unknown"])).join(","),
            new Date().toISOString()
          )
          .run();
      } catch (dbErr) {
        // Table might not exist yet — log but don't fail the request
        console.error("D1 insert failed (table may not exist):", dbErr.message);
      }
    }

    const used = result.models || result.modelsUsed || (result.model ? [result.model] : []);
    const modelUsed = used.join(", ") || "unknown";
    await audit(env, { orgId: "system", actor: "machine:vision", action: "vision.analyze", target: mode, detail: `ok · ${source} · ${modelUsed}`, request });
    return Response.json({
      success: true,
      result,
      model: modelUsed,
      models: used,
      ...(result.failedModels?.length || result.modelsFailed?.length ? { modelsFailed: result.failedModels || result.modelsFailed } : {}),
    });
  } catch (err) {
    console.error("Vision analysis error:", err);
    await audit(env, { orgId: "system", actor: "machine:vision", action: "vision.analyze", target: mode, detail: `failed · ${source}`, request });
    return Response.json(
      { success: false, error: "Vision analysis failed", detail: err.message },
      { status: 500 }
    );
  }
};

// --- D1 migration: create the audit table (run once) ---
export const onRequestGet = async (context) => {
  const { env } = context;

  // Auth check
  const authHeader = context.request.headers.get("Authorization");
  const expectedToken = env.CRON_SECRET || env.ADMIN_PASSCODE;
  if (expectedToken && authHeader !== `Bearer ${expectedToken}`) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  if (!env.DB) {
    return Response.json({ success: false, error: "D1 binding not configured" }, { status: 500 });
  }

  try {
    await env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS vision_analyses (
        id TEXT PRIMARY KEY,
        image_source TEXT,
        mode TEXT NOT NULL,
        result TEXT NOT NULL,
        model TEXT,
        created_at TEXT NOT NULL
      )`
    ).run();

    return Response.json({
      success: true,
      message: "vision_analyses table is ready. You can now POST to /api/vision/analyze.",
    });
  } catch (err) {
    return Response.json(
      { success: false, error: "Migration failed", detail: err.message },
      { status: 500 }
    );
  }
};
