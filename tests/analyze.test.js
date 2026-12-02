const assert = require("node:assert/strict");
const { test } = require("node:test");
const handler = require("../api/analyze.js");

let requestId = 0;

function request(options = {}) {
  const headers = {
    host: "scanner.test",
    "x-forwarded-proto": "https",
    "x-forwarded-for": `192.0.2.${++requestId}`
  };
  if (options.origin !== null) headers.origin = options.origin || "https://scanner.test";

  const res = {
    headers: {},
    statusCode: 0,
    body: "",
    setHeader(name, value) { this.headers[name] = value; },
    end(value = "") { this.body = value; }
  };
  const req = { method: options.method || "POST", headers, body: options.body };
  return handler(req, res).then(() => ({
    statusCode: res.statusCode,
    headers: res.headers,
    body: res.body ? JSON.parse(res.body) : null
  }));
}

function validBody() {
  return {
    image: null,
    description: "A colorful poster about clean energy.",
    theme: "Renewable energy",
    category: "Poster",
    rubric: [{ name: "Visual impact", points: 100 }]
  };
}

test("rejects requests from origins that are not configured", async t => {
  const previous = process.env.ALLOWED_ORIGINS;
  delete process.env.ALLOWED_ORIGINS;
  t.after(() => {
    if (previous === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = previous;
  });

  const response = await request({ origin: "https://untrusted.test", body: validBody() });
  assert.equal(response.statusCode, 403);
});

test("rejects duplicate rubric labels", async t => {
  const previousKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  });

  const body = validBody();
  body.rubric = [{ name: "Clarity", points: 50 }, { name: "clarity", points: 50 }];
  const response = await request({ body });
  assert.equal(response.statusCode, 400);
});

test("reports missing provider configuration instead of returning a fake score", async t => {
  const previousKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  });

  const response = await request({ body: validBody() });
  assert.equal(response.statusCode, 503);
  assert.match(response.body.error, /GEMINI_API_KEY/);
});

test("sends image-aware Gemini requests and returns validated model scores", async t => {
  const previousKey = process.env.GEMINI_API_KEY;
  const previousModel = process.env.GEMINI_MODEL;
  const previousFetch = global.fetch;
  process.env.GEMINI_API_KEY = "test-only";
  delete process.env.GEMINI_MODEL;
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    if (previousModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = previousModel;
    global.fetch = previousFetch;
  });

  const review = {
    overallFeedback: "The composition has a clear focal point.",
    scores: [{
      criterion: "Visual impact",
      score: 82,
      feedback: "The bold focal graphic is easy to notice."
    }],
    colorAssessment: "The colors have good contrast.",
    palette: [
      { hex: "#112233", name: "Deep blue" },
      { hex: "#445566", name: "Slate" },
      { hex: "#778899", name: "Gray blue" }
    ],
    improvements: ["Increase space around the headline."]
  };
  let upstreamBody;
  global.fetch = async (url, options) => {
    assert.equal(
      url,
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent"
    );
    assert.equal(options.headers["x-goog-api-key"], "test-only");
    upstreamBody = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: JSON.stringify(review) }] } }]
      })
    };
  };

  const body = validBody();
  body.image = "data:image/jpeg;base64,ZmFrZQ==";
  const response = await request({ body });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.scores[0].score, 82);
  assert.equal(upstreamBody.generationConfig.responseMimeType, "application/json");
  assert.equal(upstreamBody.contents[0].parts[0].inlineData.mimeType, "image/jpeg");
  assert.equal(upstreamBody.contents[0].parts[0].inlineData.data, "ZmFrZQ==");
  assert.match(upstreamBody.systemInstruction.parts[0].text, /do not default to 50/i);
  assert.match(upstreamBody.systemInstruction.parts[0].text, /do not impose an artificial minimum score/i);
  const prompt = upstreamBody.contents[0].parts[1].text;
  assert.match(prompt, /Do not use 50 as a neutral, average, or default score/i);
  assert.match(prompt, /Reserve scores below 60 for substantial, evidence-based shortcomings/i);
});

test("reports provider quota errors as actionable rate limits", async t => {
  const previousKey = process.env.GEMINI_API_KEY;
  const previousFetch = global.fetch;
  process.env.GEMINI_API_KEY = "test-only";
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    global.fetch = previousFetch;
  });

  global.fetch = async () => ({ ok: false, status: 429 });
  const response = await request({ body: validBody() });
  assert.equal(response.statusCode, 429);
  assert.match(response.body.error, /quota or rate limit/i);
});
