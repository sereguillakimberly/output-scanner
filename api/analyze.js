const MAX_REQUEST_BYTES = 3800000;
const MAX_IMAGE_DATA_URL_LENGTH = 3400000;
const MAX_DESCRIPTION_LENGTH = 500;
const MAX_ESSAY_LENGTH = 10000;
const MAX_ESSAY_QUESTION_LENGTH = 1000;
const REQUESTS_PER_MINUTE = 5;
const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const rateLimit = new Map();

const reviewSchema = {
  type: "object",
  properties: {
    overallFeedback: { type: "string" },
    scores: {
      type: "array",
      items: {
        type: "object",
        properties: {
          criterion: { type: "string" },
          score: { type: "integer" },
          feedback: { type: "string" }
        },
        required: ["criterion", "score", "feedback"]
      }
    },
    colorAssessment: { type: "string" },
    writingFeedback: { type: "string" },
    writingCorrections: {
      type: "array",
      items: {
        type: "object",
        properties: {
          original: { type: "string" },
          suggestion: { type: "string" },
          explanation: { type: "string" }
        },
        required: ["original", "suggestion", "explanation"]
      }
    },
    palette: {
      type: "array",
      items: {
        type: "object",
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
const essayReviewSchema = {
  ...reviewSchema,
  required: [...reviewSchema.required, "writingFeedback", "writingCorrections"]
};
const transcriptionSchema = {
  type: "object",
  properties: { transcription: { type: "string" } },
  required: ["transcription"]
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

function validImageDataUrl(image) {
  return typeof image === "string" && image.length <= MAX_IMAGE_DATA_URL_LENGTH &&
    /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image);
}

function validTranscriptionRequest(body) {
  return Boolean(body && typeof body === "object" && !Array.isArray(body) &&
    body.mode === "transcribe" && validImageDataUrl(body.image));
}

function validRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  if (typeof body.description !== "string") return false;
  if (typeof body.theme !== "string" || body.theme.length > 160) return false;
  if (!["Infographic", "Slogan", "Drawing", "Poster", "Essay"].includes(body.category)) return false;
  const maxDescriptionLength = body.category === "Essay" ? MAX_ESSAY_LENGTH : MAX_DESCRIPTION_LENGTH;
  if (body.description.length > maxDescriptionLength) return false;
  if (body.category === "Essay" && (!body.description.trim() || !body.theme.trim())) return false;
  if (body.essayQuestion !== undefined &&
      (typeof body.essayQuestion !== "string" ||
       body.essayQuestion.length > MAX_ESSAY_QUESTION_LENGTH ||
       (body.category !== "Essay" && body.essayQuestion.trim()))) return false;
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
    if (!validImageDataUrl(body.image)) return false;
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

function validateReview(review, rubric, hasImage, category) {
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
  if (category === "Essay") {
    if (typeof review.writingFeedback !== "string" || !review.writingFeedback.trim() ||
        !Array.isArray(review.writingCorrections) || review.writingCorrections.length > 6 ||
        !review.writingCorrections.every(item =>
          item && typeof item.original === "string" && item.original.trim() &&
          typeof item.suggestion === "string" && item.suggestion.trim() &&
          typeof item.explanation === "string" && item.explanation.trim()
        )) return false;
  }
  return review.palette.every(color =>
    color && typeof color.hex === "string" && /^#[0-9a-f]{6}$/i.test(color.hex) &&
    typeof color.name === "string"
  ) && review.improvements.every(item => typeof item === "string");
}

function buildPrompt(body) {
  const rubric = body.rubric.map(item => `${item.name} (maximum ${item.points} points)`).join("\n");
  const isEssay = body.category === "Essay";
  const categoryInstructions = {
    Essay: [
      "Essay mode: assess the student's writing for grammar, spelling, punctuation, sentence structure, transitions, paragraph organization, clarity, and coherence.",
      "When the teacher supplies an essay question or assignment prompt, assess whether the essay answers it. Assess class-theme relevance separately using the submitted theme. Do not invent requirements or infer a missing question.",
      "Write a concise overall writing assessment in writingFeedback. In writingCorrections, give up to six high-impact examples with an exact short quote in original, a corrected version in suggestion, and a brief reason in explanation.",
      "Preserve the student's intended meaning and voice. Do not invent errors or rewrite the whole essay; return an empty writingCorrections array if no clear corrections are needed.",
      "Set colorAssessment to 'Not applicable to essay text.' and return an empty palette."
    ],
    Infographic: [
      "For an infographic, assess hierarchy from headline to supporting details, logical grouping, labels and legends, text legibility, and whether visible charts are internally consistent.",
      "Only judge data values or claims that are legible; do not assume external factual accuracy or guess small text."
    ],
    Slogan: [
      "For a slogan, assess clarity, concision, distinctiveness, rhythm, and theme fit; do not require paragraphs or visual elements."
    ],
    Drawing: [
      "For a drawing, assess composition, balance, use of space, visible craft, color choices, and how clearly the visual communicates the theme.",
      "Consider the medium and style; do not equate realism or polish with quality."
    ],
    Poster: [
      "For a poster, assess message hierarchy, readability at a practical viewing size, contrast, spacing, and theme fit.",
      "Judge a call to action only when the assignment or visible content calls for one; do not invent requirements."
    ]
  }[body.category];
  return [
    `Output type: ${body.category}`,
    `Teacher's class theme: ${body.theme || "(not provided)"}`,
    ...(isEssay
      ? [`Teacher's essay question or assignment prompt: ${(body.essayQuestion || "").trim() || "(not provided)"}`]
      : []),
    `${isEssay ? "Student essay text" : "Creator's description or text"}: ${body.description || "(not provided)"}`,
    "",
    "Score each rubric criterion from 0 to 100 based on evidence in the submitted work. Criterion point values are weights for the final total, not a reason to change an individual score.",
    "Do not use 50 as a neutral, average, or default score. Calibrate each score to how well the work meets the criterion: 90-100 is exceptional with clear evidence; 80-89 is strong with minor refinements needed; 70-79 meets the core expectation but has noticeable room to improve; 60-69 partially meets it with significant gaps; below 60 means major parts are missing or ineffective.",
    "Reserve scores below 60 for substantial, evidence-based shortcomings. If the work meets the core expectation, score it above 60; do not lower scores just to sound critical. Do not apply a forced minimum when a criterion is genuinely unmet, and explain the evidence for any low score.",
    "Review the submitted work before scoring. Score each criterion independently and base it only on evidence in the student's work, any supplied essay question, the teacher's theme, and the criterion name.",
    "Each criterion feedback note must cite one specific visible feature or short text example and explain how it supports the score. If text is too small or unclear to read, state that uncertainty; never guess or invent wording.",
    "Respect the teacher's theme when scoring relevance.",
    ...(isEssay ? [] : ["For image-only submissions, assess the image directly."]),
    ...categoryInstructions,
    "Be specific, fair, and constructive. Do not reuse the same generic reason across criteria or invent details that are not supported by the submission. Scores are estimates, not objective facts.",
    "Return exactly one score for every criterion using its exact name, with one concise, evidence-based feedback note.",
    ...(isEssay ? [] : ["For an image, identify three to five representative visible colors as hex values and assess their combination."]),
    "Give one to four practical improvements.",
    ...(!isEssay && !body.image
      ? ["If no image was supplied, return an empty palette and say that color and layout cannot be assessed."]
      : []),
    "",
    "Rubric criteria:",
    rubric
  ].join("\n");
}

function extractGeminiText(response) {
  const parts = response.candidates && response.candidates[0] &&
    response.candidates[0].content && response.candidates[0].content.parts;
  if (!Array.isArray(parts)) return "";
  return parts.map(part => typeof part.text === "string" ? part.text : "").join("").trim();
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
  const isTranscription = Boolean(
    body && typeof body === "object" && !Array.isArray(body) && body.mode === "transcribe"
  );
  const validInput = isTranscription
    ? validTranscriptionRequest(body)
    : validRequest(body);
  if (!validInput || Buffer.byteLength(JSON.stringify(body), "utf8") > MAX_REQUEST_BYTES) {
    if (!isTranscription && body && typeof body === "object" && body.category === "Essay" &&
        (typeof body.description !== "string" || !body.description.trim() ||
         typeof body.theme !== "string" || !body.theme.trim())) {
      return sendJson(res, 400, { error: "Essay reviews require the student's writing and a class theme." });
    }
    if (isTranscription) {
      return sendJson(res, 400, { error: "Provide a valid page image to scan." });
    }
    return sendJson(res, 400, { error: "The review input is invalid or too large. Try a smaller image." });
  }
  if (!process.env.GEMINI_API_KEY) {
    return sendJson(res, 503, { error: "The AI service is not configured. Add GEMINI_API_KEY in Vercel project settings." });
  }

  const inputParts = [];
  if (body.image && (isTranscription || body.category !== "Essay")) {
    const [, mimeType, data] = body.image.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
    inputParts.push({ inlineData: { mimeType, data } });
  }
  inputParts.push({
    text: isTranscription
      ? "Transcribe all legible text from this page image exactly as written. Preserve spelling, punctuation, paragraph breaks, and reading order. Do not correct, rewrite, or summarize the text. If a word cannot be read confidently, write [unclear] instead of guessing. Return the transcription in the required JSON field."
      : buildPrompt(body)
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 50000);
  try {
    const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
    const upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "x-goog-api-key": process.env.GEMINI_API_KEY,
          "Content-Type": "application/json"
        },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text: isTranscription
                ? "You are a faithful text transcriber. Copy only words visible in the supplied image. Do not edit or infer content."
                : "You are a careful, supportive reviewer of student creative and essay work. Use only evidence in the submission; never guess unclear text or details. For essays, focus on grammar, sentence organization, and theme relevance. Follow the supplied rubric and evidence-based score bands, do not default to 50, and do not impose an artificial minimum score. Return only the required structured review."
            }]
          },
          contents: [{ role: "user", parts: inputParts }],
          generationConfig: {
            maxOutputTokens: isTranscription ? 4096 : body.category === "Essay" ? 2400 : 1800,
            temperature: isTranscription ? 0 : 0.2,
            responseMimeType: "application/json",
            responseJsonSchema: isTranscription
              ? transcriptionSchema
              : body.category === "Essay" ? essayReviewSchema : reviewSchema
          }
        })
      }
    );

    if (!upstream.ok) {
      console.error("Gemini review request failed with status", upstream.status);
      if (upstream.status === 401 || upstream.status === 403) {
        return sendJson(res, 502, {
          error: "The Gemini API key was rejected. Check GEMINI_API_KEY and confirm Gemini API access is enabled."
        });
      }
      if (upstream.status === 429) {
        return sendJson(res, 429, {
          error: "Gemini's free-tier quota or rate limit was reached. Check your Google AI Studio limits or try again later."
        });
      }
      return sendJson(res, 502, {
        error: "The Gemini provider could not complete the review. Please try again later."
      });
    }

    const completion = await upstream.json();
    const outputText = extractGeminiText(completion);
    if (!outputText) {
      return sendJson(res, 502, {
        error: isTranscription
          ? "The text scanner returned no transcription. Please try again with a clearer image."
          : "The AI returned no review. Please try again."
      });
    }
    const review = JSON.parse(outputText);
    if (isTranscription) {
      if (!review || typeof review.transcription !== "string") {
        console.error("Gemini returned an invalid text transcription.");
        return sendJson(res, 502, { error: "The text scanner returned an invalid result. Please try again." });
      }
      const transcription = review.transcription.trim();
      if (!transcription) {
        return sendJson(res, 422, { error: "No readable text was found. Try a clearer, closer image." });
      }
      if (transcription.length > MAX_ESSAY_LENGTH) {
        return sendJson(res, 413, { error: "The scanned text exceeds 10,000 characters. Scan a shorter section." });
      }
      return sendJson(res, 200, { transcription });
    }
    if (!validateReview(review, body.rubric, Boolean(body.image && body.category !== "Essay"), body.category)) {
      console.error("Gemini returned a review that did not match the requested rubric.");
      return sendJson(res, 502, { error: "The AI returned an incomplete review. Please try again." });
    }

    return sendJson(res, 200, review);
  } catch (error) {
    if (error.name === "AbortError") {
      return sendJson(res, 504, {
        error: isTranscription
          ? "Text scanning took too long. Please try again."
          : "The AI review took too long. Please try again."
      });
    }
    if (error instanceof SyntaxError) {
      console.error("Gemini returned invalid structured review data.");
      return sendJson(res, 502, {
        error: isTranscription
          ? "The text scanner returned an unreadable result. Please try again."
          : "The AI returned an unreadable review. Please try again."
      });
    }
    console.error("Gemini review request failed:", error.message);
    return sendJson(res, 502, { error: "The Gemini review service could not be reached. Please try again." });
  } finally {
    clearTimeout(timeout);
  }
};
