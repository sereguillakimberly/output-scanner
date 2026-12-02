const MAX_REQUEST_BYTES = 3800000;
const MAX_IMAGE_DATA_URL_LENGTH = 3400000;
const REQUESTS_PER_MINUTE = 5;
const rateLimit = new Map();

const reviewSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    overallFeedback: { type: "string" },
    scores: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          criterion: { type: "string" },
          score: { type: "integer", minimum: 0, maximum: 100 },
          feedback: { type: "string" }
        },
        required: ["criterion", "score", "feedback"]
      }
    },
    colorAssessment: { type: "string" },
    palette: {
      type: "array",
      maxItems: 5,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          hex: { type: "string" },
          name: { type: "string" }
        },
        required: ["hex", "name"]
      }
    },
    improvements: { type: "array", items: { type: "string" } }
  },
  required: ["overallFeedback", "scores", "colorAssessment", "palette", "improvements"]
};

function sendJson(res, status, value) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(value));
}

function firstHeader(value) {
  return Array.isArray(value) ? value[0] : value;
}

function isAllowedOrigin(req, res) {
  const origin = req.headers.origin;
  if (typeof origin !== "string") return false;

  const configuredOrigins = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean);
  const protocol = firstHeader(req.headers["x-forwarded-proto"]) || "https";
  const host = firstHeader(req.headers.host);
  const sameOrigin = host ? `${protocol}://${host}` : "";
  const allowed = configuredOrigins.length
    ? configuredOrigins.includes(origin)
    : origin === sameOrigin;

  if (allowed) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "600");
    res.setHeader("Vary", "Origin");
  }
  return allowed;
}

function validRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  if (typeof body.description !== "string" || body.description.length > 500) return false;
  if (typeof body.theme !== "string" || body.theme.length > 160) return false;
  if (!["Infographic", "Slogan", "Drawing", "Poster"].includes(body.category)) return false;
  if (!Array.isArray(body.rubric) || body.rubric.length < 1 || body.rubric.length > 8) return false;
  const rubricNames = body.rubric.map(item =>
    item && typeof item.name === "string" ? item.name.trim().toLowerCase() : ""
  );
  if (new Set(rubricNames).size !== rubricNames.length) return false;
  if (!body.rubric.every(item =>
    item && typeof item.name === "string" && item.name.trim().length > 0 &&
    item.name.length <= 60 && Number.isInteger(item.points) && item.points >= 1 && item.points <= 100
  )) return false;

  if (body.image !== null && body.image !== undefined) {
    if (typeof body.image !== "string" || body.image.length > MAX_IMAGE_DATA_URL_LENGTH) return false;
    if (!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(body.image)) return false;
  }
  return Boolean(body.image || body.description.trim());
}

function isRateLimited(req) {
  const now = Date.now();
  const forwardedFor = firstHeader(req.headers["x-forwarded-for"]);
  const ip = (forwardedFor || firstHeader(req.headers["x-real-ip"]) || "unknown")
    .toString().split(",")[0].trim();
  const recent = (rateLimit.get(ip) || []).filter(timestamp => now - timestamp < 60000);
  if (recent.length >= REQUESTS_PER_MINUTE) {
    rateLimit.set(ip, recent);
    return true;
  }
  recent.push(now);
  rateLimit.set(ip, recent);

  if (rateLimit.size > 2000) {
    for (const [key, timestamps] of rateLimit) {
      if (!timestamps.some(timestamp => now - timestamp < 60000)) rateLimit.delete(key);
    }
  }
  return false;
}

function validateReview(review, rubric, hasImage) {
  if (!review || typeof review.overallFeedback !== "string" ||
      typeof review.colorAssessment !== "string" || !Array.isArray(review.scores) ||
      review.scores.length !== rubric.length || !Array.isArray(review.palette) ||
      !Array.isArray(review.improvements) || !review.overallFeedback.trim() ||
      !review.colorAssessment.trim()) return false;

  const scoreNames = new Set();
  for (const item of review.scores) {
    if (!item || typeof item.criterion !== "string" || !Number.isInteger(item.score) ||
        item.score < 0 || item.score > 100 || typeof item.feedback !== "string" ||
        !item.feedback.trim()) return false;
    scoreNames.add(item.criterion.trim().toLowerCase());
  }
  if (scoreNames.size !== rubric.length ||
      !rubric.every(item => scoreNames.has(item.name.trim().toLowerCase()))) return false;

  if (review.palette.length > 5 || review.improvements.length < 1 || review.improvements.length > 4) return false;
  if (hasImage && review.palette.length < 3) return false;
  return review.palette.every(color =>
    color && typeof color.hex === "string" && /^#[0-9a-f]{6}$/i.test(color.hex) &&
    typeof color.name === "string"
  ) && review.improvements.every(item => typeof item === "string");
}

function buildPrompt(body) {
  const rubric = body.rubric.map(item => `${item.name} (maximum ${item.points} points)`).join("\n");
  return [
    `Output type: ${body.category}`,
    `Teacher's class theme: ${body.theme || "(not provided)"}`,
    `Creator's description or text: ${body.description || "(not provided)"}`,
    "",
    "Score each rubric criterion from 0 to 100 based on visible evidence in the image and the provided description. Criterion point values are weights for the final total, not a reason to change an individual score.",
    "Respect the teacher's theme when scoring relevance. For image-only submissions, assess the image directly.",
    "Evaluate the overall design, visual hierarchy, spacing, alignment, balance, readability, and category fit.",
    "Evaluate color combinations using the actual visible palette, contrast, saturation, and legibility; do not assume that a popular palette is automatically good.",
    "Be specific, fair, and constructive. Do not invent details that cannot be seen. Scores are estimates, not objective facts.",
    "Return exactly one score for every criterion using its exact name, with one concise evidence-based feedback note.",
    "For an image, identify three to five representative visible colors as hex values and assess their combination.",
    "Give one to four practical improvements. If no image was supplied, return an empty palette and say that color and layout cannot be assessed.",
    "",
    "Rubric criteria:",
    rubric
  ].join("\n");
}

function extractOutputText(response) {
  if (typeof response.output_text === "string") return response.output_text;
  for (const item of response.output || []) {
    for (const content of item.content || []) {
      if (content.type === "output_text" && typeof content.text === "string") return content.text;
      if (content.type === "refusal") throw new Error("The AI could not review this submission.");
    }
  }
  throw new Error("The AI returned no review. Please try again.");
}

module.exports = async function handler(req, res) {
  if (!isAllowedOrigin(req, res)) {
    return sendJson(res, 403, { error: "This site is not allowed to use the review service." });
  }
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return sendJson(res, 405, { error: "Use POST to request an AI review." });
  }
  if (isRateLimited(req)) {
    return sendJson(res, 429, { error: "Too many reviews. Please wait a minute and try again." });
  }
  const contentLength = Number(req.headers["content-length"] || 0);
  if (contentLength > MAX_REQUEST_BYTES) {
    return sendJson(res, 413, { error: "The review request is too large. Try a smaller image." });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch (error) {
      return sendJson(res, 400, { error: "The review request is not valid JSON." });
    }
  }
  if (!validRequest(body) || Buffer.byteLength(JSON.stringify(body), "utf8") > MAX_REQUEST_BYTES) {
    return sendJson(res, 400, { error: "The review input is invalid or too large. Try a smaller image." });
  }
  if (!process.env.OPENAI_API_KEY) {
    return sendJson(res, 503, { error: "The AI service is not configured. Add OPENAI_API_KEY in Vercel project settings." });
  }

  const inputContent = [];
  if (body.image) {
    inputContent.push({ type: "input_image", image_url: body.image, detail: "high" });
  }
  inputContent.push({ type: "input_text", text: buildPrompt(body) });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 50000);
  try {
    const upstream = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4.1",
        store: false,
        max_output_tokens: 1800,
        input: [
          {
            role: "system",
            content: [{
              type: "input_text",
              text: "You are a careful visual-design reviewer for student creative work. Follow the supplied rubric and return only the required structured review."
            }]
          },
          { role: "user", content: inputContent }
        ],
        text: {
          format: {
            type: "json_schema",
            name: "visual_design_review",
            strict: true,
            schema: reviewSchema
          }
        }
      })
    });

    if (!upstream.ok) {
      console.error("OpenAI review request failed with status", upstream.status);
      return sendJson(res, 502, {
        error: upstream.status === 401
          ? "The AI service key is invalid. Check OPENAI_API_KEY in Vercel settings."
          : "The AI provider could not complete the review. Please try again later."
      });
    }

    const completion = await upstream.json();
    const review = JSON.parse(extractOutputText(completion));
    if (!validateReview(review, body.rubric, Boolean(body.image))) {
      console.error("OpenAI returned a review that did not match the requested rubric.");
      return sendJson(res, 502, { error: "The AI returned an incomplete review. Please try again." });
    }

    return sendJson(res, 200, review);
  } catch (error) {
    if (error.name === "AbortError") {
      return sendJson(res, 504, { error: "The AI review took too long. Please try again." });
    }
    if (error instanceof SyntaxError) {
      console.error("OpenAI returned invalid structured review data.");
      return sendJson(res, 502, { error: "The AI returned an unreadable review. Please try again." });
    }
    console.error("AI review request failed:", error.message);
    return sendJson(res, 502, { error: "The AI review service could not be reached. Please try again." });
  } finally {
    clearTimeout(timeout);
  }
};
