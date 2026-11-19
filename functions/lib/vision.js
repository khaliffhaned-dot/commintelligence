/**
 * commet — Vision Analysis Library
 * 
 * Replaces external Hunyuan API with native Workers AI models.
 * 
 * Two-tier strategy:
 *   1. Moondream 3.1  — fast, cheap, multi-task (caption, query, detect, point)
 *   2. Llama 3.2 Vision — deeper reasoning for complex analysis
 * 
 * Uses the existing `AI` binding already configured on the commet Pages project.
 */

const MOONDREAM = "@cf/moondream/moondream3.1-9B-A2B";
const LLAMA_VISION = "@cf/meta/llama-3.2-11b-vision-instruct";

/**
 * Generate a caption / description for an image.
 * 
 * @param {Env} env - Worker environment (must include AI binding)
 * @param {string} image - Public HTTPS URL or base64 data URI
 * @param {"short"|"normal"|"long"} length - Caption verbosity
 * @returns {Promise<{caption: string, model: string}>}
 */
export async function captionImage(env, image, length = "normal") {
  const result = await env.AI.run(MOONDREAM, {
    task: "caption",
    image,
    caption_length: length,
  });
  return { caption: result.caption, model: MOONDREAM };
}

/**
 * Ask a question about an image (VQA — Visual Question Answering).
 * 
 * @param {Env} env
 * @param {string} image - Public HTTPS URL or base64 data URI
 * @param {string} question - e.g. "Is there a logo in this image?"
 * @param {boolean} reasoning - Include reasoning trace (default true)
 * @returns {Promise<{answer: string, reasoning: object|null, model: string}>}
 */
export async function queryImage(env, image, question, reasoning = true) {
  const result = await env.AI.run(MOONDREAM, {
    task: "query",
    image,
    question,
    reasoning,
    temperature: 0.2,
  });
  return {
    answer: result.answer,
    reasoning: result.reasoning || null,
    model: MOONDREAM,
  };
}

/**
 * Detect objects in an image and return bounding boxes.
 * 
 * @param {Env} env
 * @param {string} image - Public HTTPS URL or base64 data URI
 * @param {string} target - Object phrase, e.g. "person", "logo", "microphone"
 * @param {number} maxObjects - Max objects to return (1–500)
 * @returns {Promise<{objects: array, model: string}>}
 */
export async function detectObjects(env, image, target, maxObjects = 50) {
  const result = await env.AI.run(MOONDREAM, {
    task: "detect",
    image,
    target,
    max_objects: maxObjects,
  });
  return { objects: result.objects || [], model: MOONDREAM };
}

/**
 * Point to objects in an image (returns coordinates, no bounding boxes).
 * Faster than detect — use when you just need "where is it?"
 * 
 * @param {Env} env
 * @param {string} image - Public HTTPS URL or base64 data URI
 * @param {string} target - Object phrase
 * @returns {Promise<{points: array, model: string}>}
 */
export async function pointObjects(env, image, target) {
  const result = await env.AI.run(MOONDREAM, {
    task: "point",
    image,
    target,
  });
  return { points: result.points || [], model: MOONDREAM };
}

/**
 * Deep analysis using Llama 3.2 11B Vision.
 * Use this for complex reasoning that Moondream can't handle:
 *   - Sentiment analysis of a scene
 *   - Identifying AI-generated / manipulated images
 *   - Multi-step reasoning about context
 *   - Extracting structured data from documents/screenshots
 * 
 * @param {Env} env
 * @param {string} image - Public HTTPS URL or base64 data URI
 * @param {string} systemPrompt - System instructions for the model
 * @param {string} userPrompt - The question or instruction
 * @returns {Promise<{response: string, model: string}>}
 */
export async function deepAnalyze(env, image, systemPrompt, userPrompt) {
  const messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];

  const result = await env.AI.run(LLAMA_VISION, {
    messages,
    image,
    temperature: 0.3,
    max_tokens: 2048,
  });

  return {
    response: result.response || result.choices?.[0]?.message?.content || "",
    model: LLAMA_VISION,
  };
}

/**
 * Detect whether an image is likely AI-generated or manipulated.
 * Uses Llama 3.2 Vision for deep reasoning about artifacts.
 * 
 * @param {Env} env
 * @param {string} image - Public HTTPS URL or base64 data URI
 * @returns {Promise<{verdict: string, confidence: string, evidence: string, model: string}>}
 */
export async function detectAIGenerated(env, image) {
  const systemPrompt = `You are an expert forensic image analyst. You examine images for signs of AI generation or digital manipulation. Look for:
- Anatomical errors (fingers, hands, limbs, faces)
- Unnatural lighting or shadows
- Plastic / overly smooth skin textures
- Inconsistent text rendering
- Blurred or smudged background figures
- Impossible object geometry
- Symmetry artifacts

Respond in JSON format:
{"verdict": "AI-generated" | "Likely AI-generated" | "Authentic" | "Inconclusive", "confidence": "high" | "medium" | "low", "evidence": "bullet points of specific observations"}`;

  const userPrompt = "Analyze this image and determine whether it is AI-generated or a real photograph. Be specific about what you observe.";

  const result = await deepAnalyze(env, image, systemPrompt, userPrompt);

  // Try to parse JSON from the response
  let parsed;
  try {
    const jsonMatch = result.response.match(/\{[\s\S]*\}/);
    parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : null;
  } catch {
    parsed = null;
  }

  return {
    verdict: parsed?.verdict || "Inconclusive",
    confidence: parsed?.confidence || "low",
    evidence: parsed?.evidence || result.response,
    model: LLAMA_VISION,
  };
}

/**
 * Full media analysis pipeline for commet — the all-in-one function.
 * Runs Moondream for fast captioning + object detection, then optionally
 * deep analysis with Llama Vision if requested.
 * 
 * @param {Env} env
 * @param {string} image - Public HTTPS URL or base64 data URI
 * @param {object} options
 * @param {boolean} options.includeCaption - Generate image caption (default true)
 * @param {boolean} options.includeObjects - Detect common objects (default true)
 * @param {boolean} options.includeAICheck - Check if AI-generated (default false — uses Llama Vision, slower)
 * @param {string} options.customQuestion - Ask a custom question about the image
 * @returns {Promise<object>} Combined analysis results
 */
export async function analyzeMedia(env, image, options = {}) {
  const {
    includeCaption = true,
    includeObjects = true,
    includeAICheck = false,
    customQuestion = null,
  } = options;

  const tasks = [];

  if (includeCaption) {
    tasks.push(captionImage(env, image, "long").then(r => ({ type: "caption", ...r })));
  }

  if (includeObjects) {
    tasks.push(detectObjects(env, image, "person, logo, text, microphone, camera, screen", 100).then(r => ({ type: "objects", ...r })));
  }

  if (customQuestion) {
    tasks.push(queryImage(env, image, customQuestion, true).then(r => ({ type: "custom_qa", ...r })));
  }

  if (includeAICheck) {
    tasks.push(detectAIGenerated(env, image).then(r => ({ type: "ai_check", ...r })));
  }

  const results = await Promise.all(tasks);

  // Organize results by type
  const analysis = { timestamp: new Date().toISOString() };
  for (const r of results) {
    switch (r.type) {
      case "caption":
        analysis.caption = r.caption;
        break;
      case "objects":
        analysis.objects = r.objects;
        break;
      case "custom_qa":
        analysis.customAnswer = r.answer;
        analysis.reasoning = r.reasoning;
        break;
      case "ai_check":
        analysis.aiCheck = {
          verdict: r.verdict,
          confidence: r.confidence,
          evidence: r.evidence,
        };
        break;
    }
  }

  analysis.modelsUsed = [...new Set(results.map(r => r.model))];
  return analysis;
}
