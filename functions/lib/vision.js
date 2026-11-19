/**
 * commet — Vision Analysis Library
 *
 * Every function asks ALL the vision models (Qwen 3.8 27B and DeepSeek V4.1 Flash, see _lib/vision-models.js) about the same image and reports
 * which ones answered. `image` is a data URI produced by loadImage(), so any image type or web address the caller gave has already been
 * turned into the picture itself. Results keep a primary answer (from the first model that answered) and the full set per model.
 */
import { askModels } from "../_lib/vision-models.js";
import { forensicReview } from "../_lib/forensic.js";

const meta = (r) => ({ model: r.answers[0].model, models: r.answers.map((a) => a.model), failedModels: r.failed.map((f) => f.model) });
const byModel = (r, pick) => Object.fromEntries(r.answers.map((a) => [a.model, pick(a)]));

const LENGTHS = { short: "one sentence", normal: "two or three sentences", long: "a detailed paragraph covering subjects, setting, text, colours and mood" };

/** A caption for the image. Returns { caption, captions: {model: text}, model, models }. */
export async function captionImage(env, image, length = "normal", ctx = {}) {
  const r = await askModels(env, {
    system: "You describe images accurately and plainly. Describe only what is visible. Reply with the description only.",
    prompt: `Describe this image in ${LENGTHS[length] || LENGTHS.normal}.`,
    image, task: "vision.caption", orgId: ctx.orgId, maxTokens: 1200,
  });
  return { caption: r.answers[0].text, captions: byModel(r, (a) => a.text), ...meta(r) };
}

/** Answers a question about the image. Returns { answer, answers: {model: text}, reasoning, model, models }. */
export async function queryImage(env, image, question, reasoning = true, ctx = {}) {
  const r = await askModels(env, {
    system: "You answer questions about an image truthfully, using only what is visible. If it cannot be told from the image, say so.",
    prompt: `${question}${reasoning ? "\n\nGive the answer first, then one short sentence on what in the image supports it." : ""}`,
    image, task: "vision.query", orgId: ctx.orgId, maxTokens: 1500,
  });
  return { answer: r.answers[0].text, answers: byModel(r, (a) => a.text), reasoning: reasoning ? r.answers[0].text : null, ...meta(r) };
}

const clamp01 = (n) => Math.min(1, Math.max(0, n));
/** Coordinates come back as 0-1, or on a 0-1000 grid from some models: both become 0-1. */
const scaleOf = (values) => (values.some((v) => Number(v) > 1.5) ? 1000 : 1);
const unit = (n, scale) => clamp01(Number(n) / scale);

function boxesFrom(json, max) {
  const list = Array.isArray(json && json.objects) ? json.objects : [];
  const rows = list.map((o) => {
    const b = Array.isArray(o.bbox) ? o.bbox : [o.x_min, o.y_min, o.x_max, o.y_max];
    return { label: String(o.label || o.name || "").slice(0, 80), box: b.map(Number) };
  }).filter((o) => o.box.length === 4 && o.box.every(Number.isFinite));
  const s = scaleOf(rows.flatMap((o) => o.box));
  return rows.slice(0, max).map((o) => ({ label: o.label, x_min: unit(o.box[0], s), y_min: unit(o.box[1], s), x_max: unit(o.box[2], s), y_max: unit(o.box[3], s) }));
}

/** Finds objects and returns boxes as fractions of the image (0-1). Returns { objects, objectsByModel, model, models }. */
export async function detectObjects(env, image, target, maxObjects = 50, ctx = {}) {
  const r = await askModels(env, {
    system: "You locate objects in images. Reply with a single JSON object only, no commentary.",
    prompt: `Find every "${target}" in this image. Reply as {"objects":[{"label":"...","bbox":[x_min,y_min,x_max,y_max]}]} with coordinates as fractions of the image width and height between 0 and 1. Use {"objects":[]} if there are none.`,
    image, task: "vision.detect", orgId: ctx.orgId, maxTokens: 2500, expectJson: true,
  });
  const per = byModel(r, (a) => boxesFrom(a.json, maxObjects));
  return { objects: per[r.answers[0].model] || [], objectsByModel: per, ...meta(r) };
}

/** Points to objects and returns positions as fractions of the image (0-1). Returns { points, pointsByModel, model, models }. */
export async function pointObjects(env, image, target, ctx = {}) {
  const r = await askModels(env, {
    system: "You point to objects in images. Reply with a single JSON object only, no commentary.",
    prompt: `Point to the centre of every "${target}" in this image. Reply as {"points":[{"label":"...","x":0.5,"y":0.5}]} with x and y as fractions of the image width and height between 0 and 1. Use {"points":[]} if there are none.`,
    image, task: "vision.point", orgId: ctx.orgId, maxTokens: 1500, expectJson: true,
  });
  const read = (json) => {
    const rows = (Array.isArray(json && json.points) ? json.points : []).map((p) => ({ label: String(p.label || "").slice(0, 80), x: Number(p.x), y: Number(p.y) })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    const s = scaleOf(rows.flatMap((p) => [p.x, p.y]));
    return rows.map((p) => ({ label: p.label, x: unit(p.x, s), y: unit(p.y, s) }));
  };
  const per = byModel(r, (a) => read(a.json));
  return { points: per[r.answers[0].model] || [], pointsByModel: per, ...meta(r) };
}

/** Free-form analysis with your own instructions. Returns { response, responses: {model: text}, model, models }. */
export async function deepAnalyze(env, image, systemPrompt, userPrompt, ctx = {}) {
  const r = await askModels(env, { system: systemPrompt, prompt: userPrompt, image, task: "vision.deep", orgId: ctx.orgId, maxTokens: 2500 });
  return { response: r.answers[0].text, responses: byModel(r, (a) => a.text), ...meta(r) };
}

/**
 * Whether the image looks AI-generated or manipulated: a systematic forensic review by every model, with a second look for any model that
 * found nothing (see _lib/forensic.js). Returns { verdict, confidence, confidenceScore, findings, evidence, disagreement, verdicts, rechecked,
 * model, models, failedModels }. An opinion from how the picture looks, never proof.
 */
export const detectAIGenerated = (env, image, ctx = {}) => forensicReview(env, image, ctx);

/**
 * Full pipeline: caption, objects, a custom question and the AI check, run together.
 * Returns the combined analysis; `modelsUsed` lists every model that answered at least once.
 */
export async function analyzeMedia(env, image, options = {}, ctx = {}) {
  const { includeCaption = true, includeObjects = true, includeAICheck = false, customQuestion = null } = options;
  const tasks = [];
  if (includeCaption) tasks.push(captionImage(env, image, "long", ctx).then((r) => ({ type: "caption", ...r })));
  if (includeObjects) tasks.push(detectObjects(env, image, "person, logo, text, microphone, camera, screen", 100, ctx).then((r) => ({ type: "objects", ...r })));
  if (customQuestion) tasks.push(queryImage(env, image, customQuestion, true, ctx).then((r) => ({ type: "custom_qa", ...r })));
  if (includeAICheck) tasks.push(detectAIGenerated(env, image, ctx).then((r) => ({ type: "ai_check", ...r })));
  const results = await Promise.all(tasks);

  const analysis = { timestamp: new Date().toISOString() };
  for (const r of results) {
    if (r.type === "caption") { analysis.caption = r.caption; analysis.captions = r.captions; }
    else if (r.type === "objects") { analysis.objects = r.objects; analysis.objectsByModel = r.objectsByModel; }
    else if (r.type === "custom_qa") { analysis.customAnswer = r.answer; analysis.customAnswers = r.answers; analysis.reasoning = r.reasoning; }
    else if (r.type === "ai_check") analysis.aiCheck = { verdict: r.verdict, confidence: r.confidence, confidenceScore: r.confidenceScore, evidence: r.evidence, findings: r.findings, disagreement: r.disagreement, verdicts: r.verdicts };
  }
  analysis.modelsUsed = [...new Set(results.flatMap((r) => r.models))];
  const failed = [...new Set(results.flatMap((r) => r.failedModels))];
  if (failed.length) analysis.modelsFailed = failed;
  return analysis;
}
