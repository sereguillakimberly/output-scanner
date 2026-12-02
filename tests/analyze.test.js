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
  const previousKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  });

  const body = validBody();
  body.rubric = [{ name: "Clarity", points: 50 }, { name: "clarity", points: 50 }];
  const response = await request({ body });
  assert.equal(response.statusCode, 400);
});

test("reports missing provider configuration instead of returning a fake score", async t => {
  const previousKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  });

  const response = await request({ body: validBody() });
  assert.equal(response.statusCode, 503);
  assert.match(response.body.error, /OPENAI_API_KEY/);
});

test("sends a non-stored request and returns validated model scores", async t => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousFetch = global.fetch;
  process.env.OPENAI_API_KEY = "test-only";
  t.after(() => {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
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
    palette: [],
    improvements: ["Increase space around the headline."]
  };
  let upstreamBody;
  global.fetch = async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    upstreamBody = JSON.parse(options.body);
    return { ok: true, json: async () => ({ output_text: JSON.stringify(review) }) };
  };

  const response = await request({ body: validBody() });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.scores[0].score, 82);
  assert.equal(upstreamBody.store, false);
  assert.equal(upstreamBody.model, "gpt-4.1");
});
