/**
 * commet — Vision Analysis Library
 *
 * Every function asks BOTH vision models (Qwen 3.8 27B and GLM-5.3 Flash, see _lib/vision-models.js) about the same image and reports
 * which ones answered. `image` is a data URI produced by loadImage(), so any image type or web address the caller gave has already been
 * turned into the picture itself. Results keep a primary answer (from the first model that answered) and the full set per model.
 */
import { askBoth } from "../_lib/vision-models.js";

const meta = (r) => ({ model: r.answers[0].model, models: r.answers.map((a) => a.model), failedModels: r.failed.map((f) => f.model) });
const byModel = (r, pick) => Object.fromEntries(r.answers.map((a) => [a.model, pick(a)]));

const LENGTHS = { short: "one sentence", normal: "two or three sentences", long: "a detailed paragraph covering subjects, setting, text, colours and mood" };

/** A caption for the image. Returns { caption, captions: {model: text}, model, models }. */
export async function captionImage(env, image, length = "normal", ctx = {}) {
  const r = await askBoth(env, {
    system: "You describe images accurately and plainly. Describe only what is visible. Reply with the description only.",
    prompt: `Describe this image in ${LENGTHS[length] || LENGTHS.normal}.`,
    image, task: "vision.caption", orgId: ctx.orgId, maxTokens: 1200,
  });
  return { caption: r.answers[0].text, captions: byModel(r, (a) => a.text), ...meta(r) };
}

/** Answers a question about the image. Returns { answer, answers: {model: text}, reasoning, model, models }. */
export async function queryImage(env, image, question, reasoning = true, ctx = {}) {
  const r = await askBoth(env, {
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
  const r = await askBoth(env, {
    system: "You locate objects in images. Reply with a single JSON object only, no commentary.",
    prompt: `Find every "${target}" in this image. Reply as {"objects":[{"label":"...","bbox":[x_min,y_min,x_max,y_max]}]} with coordinates as fractions of the image width and height between 0 and 1. Use {"objects":[]} if there are none.`,
    image, task: "vision.detect", orgId: ctx.orgId, maxTokens: 2500, expectJson: true,
  });
  const per = byModel(r, (a) => boxesFrom(a.json, maxObjects));
  return { objects: per[r.answers[0].model] || [], objectsByModel: per, ...meta(r) };
}

/** Points to objects and returns positions as fractions of the image (0-1). Returns { points, pointsByModel, model, models }. */
export async function pointObjects(env, image, target, ctx = {}) {
  const r = await askBoth(env, {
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
  const r = await askBoth(env, { system: systemPrompt, prompt: userPrompt, image, task: "vision.deep", orgId: ctx.orgId, maxTokens: 2500 });
  return { response: r.answers[0].text, responses: byModel(r, (a) => a.text), ...meta(r) };
}

const VERDICT_SCORE = { "ai-generated": 1, "likely ai-generated": 0.75, "inconclusive": 0.5, "likely authentic": 0.25, "authentic": 0 };
const verdictScore = (v) => VERDICT_SCORE[String(v || "").trim().toLowerCase()];
const scoreToVerdict = (s) => (s >= 0.875 ? "AI-generated" : s >= 0.625 ? "Likely AI-generated" : s > 0.375 ? "Inconclusive" : s > 0.125 ? "Likely authentic" : "Authentic");

/**
 * Whether the image looks AI-generated or manipulated. Each model gives a verdict; the result is the middle of the two, and when they
 * disagree by more than one step it is "Inconclusive". An opinion from how the picture looks, never proof.
 * Returns { verdict, confidence, evidence, disagreement, verdicts: {model: verdict}, model, models }.
 */
export async function detectAIGenerated(env, image, ctx = {}) {
  const r = await askBoth(env, {
    system: `You are a careful forensic image analyst. You look for visible signs of AI generation or manipulation: anatomical errors, unnatural lighting, plastic skin, garbled text, smudged background figures, impossible geometry, repeated patterns. You cannot see file data and modern generators are very realistic, so say Inconclusive when you cannot tell. Reply with a single JSON object only: {"verdict":"AI-generated"|"Likely AI-generated"|"Inconclusive"|"Likely authentic"|"Authentic","confidence":"high"|"medium"|"low","evidence":"specific visible observations"}`,
    prompt: "Is this image AI-generated or manipulated, or a real photograph? Be specific about what you see.",
    image, task: "vision.ai_detect", orgId: ctx.orgId, maxTokens: 1800, expectJson: true,
  });
  const verdicts = byModel(r, (a) => (a.json && a.json.verdict) || "Inconclusive");
  const scores = r.answers.map((a) => verdictScore(a.json && a.json.verdict)).filter((s) => s !== undefined);
  const spread = scores.length > 1 ? Math.max(...scores) - Math.min(...scores) : 0;
  const disagreement = spread > 0.3;
  const score = scores.length ? scores.reduce((x, y) => x + y, 0) / scores.length : 0.5;
  const confidences = r.answers.map((a) => String((a.json && a.json.confidence) || "low").toLowerCase());
  const confidence = disagreement || scores.length < r.answers.length ? "low" : confidences.includes("low") ? "low" : confidences.every((c) => c === "high") ? "high" : "medium";
  const evidence = r.answers.map((a) => `${a.model}: ${String((a.json && a.json.evidence) || a.text).slice(0, 600)}`).join("\n");
  return { verdict: disagreement ? "Inconclusive" : scoreToVerdict(score), confidence, evidence, disagreement, verdicts, ...meta(r) };
}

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
    else if (r.type === "ai_check") analysis.aiCheck = { verdict: r.verdict, confidence: r.confidence, evidence: r.evidence, disagreement: r.disagreement, verdicts: r.verdicts };
  }
  analysis.modelsUsed = [...new Set(results.flatMap((r) => r.models))];
  const failed = [...new Set(results.flatMap((r) => r.failedModels))];
  if (failed.length) analysis.modelsFailed = failed;
  return analysis;
}
