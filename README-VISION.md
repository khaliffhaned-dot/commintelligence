# Vision Analysis Module for commet

Replaces the external Hunyuan API with native Workers AI models using your existing `AI` binding.

## Files

```
functions/
├── api/
│   └── vision/
│       └── analyze.js    # API endpoint: POST /api/vision/analyze
└── lib/
    └── vision.js          # Core vision library (importable functions)
```

## Models Used

| Model | ID | Role | Speed | Cost |
|---|---|---|---|---|
| **Moondream 3.1** | `@cf/moondream/moondream3.1-9B-A2B` | Fast tasks: caption, query, detect, point | ~480-770ms | $0.30/M in, $1.00/M out |
| **Llama 3.2 Vision** | `@cf/meta/llama-3.2-11b-vision-instruct` | Deep reasoning, AI-detection, complex analysis | ~2-5s | Higher |

## Quick Start

### 1. Initialize the D1 audit table (run once)

```bash
curl -X GET https://peranti.app/api/vision/analyze \
  -H "Authorization: Bearer YOUR_CRON_SECRET"
```

### 2. Caption an image

```bash
curl -X POST https://peranti.app/api/vision/analyze \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_CRON_SECRET" \
  -d '{
    "image": "https://example.com/news-photo.jpg",
    "mode": "caption"
  }'
```

### 3. Ask a question about an image

```bash
curl -X POST https://peranti.app/api/vision/analyze \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_CRON_SECRET" \
  -d '{
    "image": "https://example.com/news-photo.jpg",
    "mode": "query",
    "question": "Is there a corporate logo visible in this image?"
  }'
```

### 4. Detect objects

```bash
curl -X POST https://peranti.app/api/vision/analyze \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_CRON_SECRET" \
  -d '{
    "image": "https://example.com/news-photo.jpg",
    "mode": "detect",
    "target": "person"
  }'
```

### 5. Check if an image is AI-generated

```bash
curl -X POST https://peranti.app/api/vision/analyze \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_CRON_SECRET" \
  -d '{
    "image": "https://example.com/suspicious-image.jpg",
    "mode": "ai_check"
  }'
```

### 6. Full analysis (caption + objects + custom question)

```bash
curl -X POST https://peranti.app/api/vision/analyze \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_CRON_SECRET" \
  -d '{
    "image": "https://example.com/news-photo.jpg",
    "mode": "full",
    "options": {
      "includeCaption": true,
      "includeObjects": true,
      "includeAICheck": true,
      "customQuestion": "What is the overall sentiment of this scene?"
    }
  }'
```

## Using in your Pages Functions

You can also import the library directly in any other function:

```javascript
import { captionImage, detectAIGenerated, analyzeMedia } from "../lib/vision.js";

export const onRequestPost = async ({ request, env }) => {
  const { imageUrl } = await request.json();
  
  // Fast caption with Moondream
  const { caption } = await captionImage(env, imageUrl, "short");
  
  // Check if AI-generated (uses Llama Vision)
  const { verdict, evidence } = await detectAIGenerated(env, imageUrl);
  
  return Response.json({ caption, aiVerdict: verdict, evidence });
};
```

## Why this replaces Hunyuan

| | Hunyuan (external API) | Workers AI (native) |
|---|---|---|
| **Latency** | External network call (~1-3s) | Edge inference (~0.5-1s) |
| **Auth** | API key management | Built-in binding, no key needed |
| **Cost** | Per-call external pricing | Workers AI pricing (often cheaper) |
| **Reliability** | External service dependency | Cloudflare-managed, 100% uptime SLA |
| **Data privacy** | Data leaves Cloudflare | Zero data retention, stays on edge |
| **Rate limits** | External limits | Your own rate limiting via KV |

## Migration steps

1. Copy `functions/lib/vision.js` and `functions/api/vision/analyze.js` to your repo
2. Run `GET /api/vision/analyze` once to create the D1 audit table
3. Replace Hunyuan API calls in your existing code with imports from `lib/vision.js`
4. Remove `HUNYUAN_API_KEY` from your secrets once fully migrated
5. Deploy via your normal `git push` to `main`
