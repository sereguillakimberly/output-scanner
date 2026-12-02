const assert = require("node:assert/strict");
const { test } = require("node:test");
const handler = require("../api/analyze.js");

let requestId = 0;

function request(options = {}) {
  const headers = {
    host: "scanner.test",
    "x-forwarded-proto": "https",
    "x-forwarded-for": `192.0.2.${++requestId}`,
    authorization: options.authorization === undefined ? "Bearer test-token" : options.authorization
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
  const config = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    OWNER_EMAIL: process.env.OWNER_EMAIL
  };
  process.env.SUPABASE_URL = "https://project.supabase.co";
  process.env.SUPABASE_ANON_KEY = "test-anon";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  process.env.OWNER_EMAIL = "owner@example.com";
  const upstreamFetch = global.fetch;
  global.fetch = async (url, fetchOptions = {}) => {
    const requestUrl = String(url);
    if (requestUrl.endsWith("/auth/v1/user")) {
      if (!fetchOptions.headers || fetchOptions.headers.Authorization !== "Bearer test-token") {
        return { ok: false, status: 401, json: async () => ({}) };
      }
      const user = options.authUser || {
        id: "11111111-1111-4111-8111-111111111111",
        email: "teacher@example.com",
        email_confirmed_at: "2025-01-01T00:00:00.000Z"
      };
      return { ok: true, status: 200, json: async () => user };
    }
    if (requestUrl.includes("/rest/v1/teacher_access_requests")) {
      const requests = options.accessRequests === undefined
        ? [{ id: "22222222-2222-4222-8222-222222222222", status: "approved" }]
        : options.accessRequests;
      return { ok: true, status: 200, text: async () => JSON.stringify(requests) };
    }
    return upstreamFetch(url, fetchOptions);
  };

  return handler(req, res)
    .then(() => ({
      statusCode: res.statusCode,
      headers: res.headers,
      body: res.body ? JSON.parse(res.body) : null
    }))
    .finally(() => {
      global.fetch = upstreamFetch;
      Object.entries(config).forEach(([name, value]) => {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      });
    });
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

test("requires a confirmed signed-in user before using the review service", async t => {
  const previousKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  });

  const unauthenticated = await request({ authorization: null, body: validBody() });
  assert.equal(unauthenticated.statusCode, 401);

  const unconfirmed = await request({
    authUser: {
      id: "11111111-1111-4111-8111-111111111111",
      email: "teacher@example.com"
    },
    body: validBody()
  });
  assert.equal(unconfirmed.statusCode, 401);
});

test("requires owner approval for a teacher review request", async t => {
  const previousKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  });

  const response = await request({ accessRequests: [], body: validBody() });
  assert.equal(response.statusCode, 403);
  assert.match(response.body.error, /owner approval/i);
});

test("allows the configured owner without a teacher access-request row", async t => {
  const previousKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  });

  const response = await request({
    authUser: {
      id: "33333333-3333-4333-8333-333333333333",
      email: "owner@example.com",
      email_confirmed_at: "2025-01-01T00:00:00.000Z"
    },
    body: validBody()
  });
  assert.equal(response.statusCode, 503);
  assert.match(response.body.error, /GEMINI_API_KEY/);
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
  assert.equal(upstreamBody.generationConfig.temperature, 0.2);
  assert.equal(upstreamBody.contents[0].parts[0].inlineData.mimeType, "image/jpeg");
  assert.equal(upstreamBody.contents[0].parts[0].inlineData.data, "ZmFrZQ==");
  assert.match(upstreamBody.systemInstruction.parts[0].text, /never guess unclear text or details/i);
  assert.match(upstreamBody.systemInstruction.parts[0].text, /do not default to 50/i);
  assert.match(upstreamBody.systemInstruction.parts[0].text, /do not impose an artificial minimum score/i);
  const prompt = upstreamBody.contents[0].parts[1].text;
  assert.match(prompt, /Do not use 50 as a neutral, average, or default score/i);
  assert.match(prompt, /Reserve scores below 60 for substantial, evidence-based shortcomings/i);
  assert.match(prompt, /score each criterion independently/i);
  assert.match(prompt, /cite one specific visible feature or short text example/i);
  assert.match(prompt, /For a poster, assess message hierarchy/i);
});

test("uses distinct evaluation guidance for every visual output type", async t => {
  const previousKey = process.env.GEMINI_API_KEY;
  const previousFetch = global.fetch;
  process.env.GEMINI_API_KEY = "test-only";
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    global.fetch = previousFetch;
  });

  const cases = [
    ["Infographic", /visible charts are internally consistent/i],
    ["Slogan", /do not require paragraphs or visual elements/i],
    ["Drawing", /do not equate realism or polish with quality/i],
    ["Poster", /do not invent requirements/i]
  ];
  let prompt = "";
  global.fetch = async (url, options) => {
    const requestBody = JSON.parse(options.body);
    prompt = requestBody.contents[0].parts[0].text;
    const review = {
      overallFeedback: "The work addresses the supplied theme.",
      scores: [{ criterion: "Criterion", score: 80, feedback: "Visible details support the criterion." }],
      colorAssessment: "No image was supplied.",
      palette: [],
      improvements: ["Clarify one supporting detail."]
    };
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: JSON.stringify(review) }] } }]
      })
    };
  };

  for (const [category, guidance] of cases) {
    const body = validBody();
    body.category = category;
    body.image = null;
    body.rubric = [{ name: "Criterion", points: 100 }];
    const response = await request({ body });
    assert.equal(response.statusCode, 200);
    assert.match(prompt, guidance);
  }
});

test("checks essay grammar, organization, and theme with specific corrections", async t => {
  const previousKey = process.env.GEMINI_API_KEY;
  const previousFetch = global.fetch;
  process.env.GEMINI_API_KEY = "test-only";
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    global.fetch = previousFetch;
  });

  const review = {
    overallFeedback: "The essay addresses renewable energy and has a clear central idea.",
    scores: [
      { criterion: "Grammar & mechanics", score: 84, feedback: "Most sentences are grammatically complete." },
      { criterion: "Sentence organization", score: 78, feedback: "The second paragraph changes topics abruptly." },
      { criterion: "Theme relevance", score: 88, feedback: "The examples connect to renewable energy." },
      { criterion: "Clarity & coherence", score: 82, feedback: "The main argument is understandable." }
    ],
    colorAssessment: "Not applicable to essay text.",
    writingFeedback: "The essay is relevant and understandable, with a few sentence-level edits to improve flow.",
    writingCorrections: [{
      original: "Solar panels is useful.",
      suggestion: "Solar panels are useful.",
      explanation: "The plural subject 'panels' takes the plural verb 'are'."
    }],
    palette: [],
    improvements: ["Add a transition before the second paragraph."]
  };
  let upstreamBody;
  global.fetch = async (url, options) => {
    upstreamBody = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: JSON.stringify(review) }] } }]
      })
    };
  };

  const body = validBody();
  body.category = "Essay";
  body.image = "data:image/jpeg;base64,ZmFrZQ==";
  body.description = ("Solar energy helps communities. Solar panels is useful. ").repeat(12);
  body.theme = "Renewable energy";
  body.essayQuestion = "How can solar energy help communities?";
  body.rubric = [
    { name: "Grammar & mechanics", points: 30 },
    { name: "Sentence organization", points: 25 },
    { name: "Theme relevance", points: 25 },
    { name: "Clarity & coherence", points: 20 }
  ];
  const response = await request({ body });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.writingCorrections[0].suggestion, "Solar panels are useful.");
  assert.equal(upstreamBody.contents[0].parts.length, 1);
  assert.equal(upstreamBody.contents[0].parts[0].text.includes("Student essay text"), true);
  assert.ok(upstreamBody.generationConfig.responseJsonSchema.required.includes("writingCorrections"));
  const prompt = upstreamBody.contents[0].parts[0].text;
  assert.match(prompt, /grammar, spelling, punctuation, sentence structure/i);
  assert.match(prompt, /teacher's class theme/i);
  assert.match(prompt, /Teacher's essay question or assignment prompt: How can solar energy help communities\?/i);
  assert.match(prompt, /assess whether the essay answers it/i);
  assert.match(prompt, /writingCorrections/i);
  assert.match(prompt, /each criterion feedback note must cite one specific visible feature or short text example/i);

  delete body.essayQuestion;
  const withoutQuestion = await request({ body });
  assert.equal(withoutQuestion.statusCode, 200);
  assert.match(
    upstreamBody.contents[0].parts[0].text,
    /Teacher's essay question or assignment prompt: \(not provided\)/i
  );
});

test("requires essay text and a class theme for essay reviews", async () => {
  const body = validBody();
  body.category = "Essay";
  body.theme = "";
  const missingTheme = await request({ body });
  assert.equal(missingTheme.statusCode, 400);
  assert.match(missingTheme.body.error, /essay reviews require.*class theme/i);

  body.theme = "Renewable energy";
  body.description = "";
  const missingText = await request({ body });
  assert.equal(missingText.statusCode, 400);
  assert.match(missingText.body.error, /essay reviews require.*writing/i);

  body.description = "x".repeat(10001);
  const tooLong = await request({ body });
  assert.equal(tooLong.statusCode, 400);

  body.description = "A valid essay about renewable energy.";
  body.essayQuestion = "x".repeat(1001);
  const questionTooLong = await request({ body });
  assert.equal(questionTooLong.statusCode, 400);
});

test("transcribes scanned page images without applying the essay review schema", async t => {
  const previousKey = process.env.GEMINI_API_KEY;
  const previousFetch = global.fetch;
  process.env.GEMINI_API_KEY = "test-only";
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    global.fetch = previousFetch;
  });

  let upstreamBody;
  global.fetch = async (url, options) => {
    upstreamBody = JSON.parse(options.body);
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: JSON.stringify({
          transcription: "A student wrote this answer."
        }) }] } }]
      })
    };
  };

  const response = await request({
    body: { mode: "transcribe", image: "data:image/jpeg;base64,ZmFrZQ==" }
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.transcription, "A student wrote this answer.");
  assert.equal(upstreamBody.contents[0].parts[0].inlineData.mimeType, "image/jpeg");
  assert.match(upstreamBody.contents[0].parts[1].text, /preserve spelling, punctuation, paragraph breaks/i);
  assert.equal(upstreamBody.generationConfig.temperature, 0);
  assert.deepEqual(upstreamBody.generationConfig.responseJsonSchema.required, ["transcription"]);
});

test("rejects invalid scans and reports pages without readable text", async t => {
  const previousKey = process.env.GEMINI_API_KEY;
  const previousFetch = global.fetch;
  process.env.GEMINI_API_KEY = "test-only";
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
    global.fetch = previousFetch;
  });

  let fetchCalls = 0;
  global.fetch = async () => {
    fetchCalls += 1;
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ transcription: "  " }) }] } }]
      })
    };
  };

  const invalid = await request({ body: { mode: "transcribe", image: "not-an-image" } });
  assert.equal(invalid.statusCode, 400);
  assert.equal(fetchCalls, 0);

  const unreadable = await request({
    body: { mode: "transcribe", image: "data:image/jpeg;base64,ZmFrZQ==" }
  });
  assert.equal(unreadable.statusCode, 422);
  assert.match(unreadable.body.error, /no readable text/i);
  assert.equal(fetchCalls, 1);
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
