const assert = require("node:assert/strict");
const { test } = require("node:test");
const accessHandler = require("../api/access.js");
const authConfigHandler = require("../api/auth-config.js");

const teacher = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "teacher@example.com",
  email_confirmed_at: "2025-01-01T00:00:00.000Z"
};
const owner = {
  id: "33333333-3333-4333-8333-333333333333",
  email: "owner@example.com",
  email_confirmed_at: "2025-01-01T00:00:00.000Z"
};

function invoke(handler, options = {}) {
  const headers = {
    host: "scanner.test",
    "x-forwarded-proto": "https",
    authorization: options.authorization === undefined ? "Bearer test-token" : options.authorization
  };
  if (options.origin !== null) headers.origin = options.origin || "https://scanner.test";
  const req = {
    method: options.method || "GET",
    headers,
    body: options.body
  };
  const res = {
    headers: {},
    statusCode: 0,
    body: "",
    setHeader(name, value) { this.headers[name] = value; },
    end(value = "") { this.body = value; }
  };
  const env = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    OWNER_EMAIL: process.env.OWNER_EMAIL,
    supabase_anon_key: process.env.supabase_anon_key,
    supabase_service_role_key: process.env.supabase_service_role_key,
    SUPABSE_ANON_KEY: process.env.SUPABSE_ANON_KEY
  };
  process.env.SUPABASE_URL = "https://project.supabase.co";
  process.env.SUPABASE_ANON_KEY = "test-anon";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  process.env.OWNER_EMAIL = "owner@example.com";
  if (options.lowercaseKeys) {
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.supabase_anon_key = "test-anon-lower";
    process.env.supabase_service_role_key = "test-service-role-lower";
  }
  if (options.misspelledAnonKey) {
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.supabase_anon_key;
    process.env.SUPABSE_ANON_KEY = "test-anon-misspelled";
  }
  const originalFetch = global.fetch;
  const state = options.state || { requests: [] };
  global.fetch = async (url, fetchOptions = {}) => {
    const requestUrl = new URL(String(url));
    if (requestUrl.pathname === "/auth/v1/user") {
      if (!fetchOptions.headers || fetchOptions.headers.Authorization !== "Bearer test-token") {
        return { ok: false, status: 401, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => options.user || teacher
      };
    }
    if (requestUrl.pathname === "/rest/v1/teacher_access_requests") {
      state.serviceRoleApiKeys = state.serviceRoleApiKeys || [];
      state.serviceRoleApiKeys.push(fetchOptions.headers && fetchOptions.headers.apikey);
      const method = fetchOptions.method || "GET";
      if (method === "GET") {
        let rows = state.requests;
        const userId = requestUrl.searchParams.get("user_id");
        const requestId = requestUrl.searchParams.get("id");
        if (userId) rows = rows.filter(row => `eq.${row.user_id}` === userId);
        if (requestId) rows = rows.filter(row => `eq.${row.id}` === requestId);
        return { ok: true, status: 200, text: async () => JSON.stringify(rows) };
      }
      const body = JSON.parse(fetchOptions.body);
      if (method === "POST") {
        const row = {
          id: "22222222-2222-4222-8222-222222222222",
          ...body
        };
        state.requests.push(row);
        return { ok: true, status: 201, text: async () => JSON.stringify([row]) };
      }
      if (method === "PATCH") {
        const requestId = requestUrl.searchParams.get("id");
        const row = state.requests.find(item => `eq.${item.id}` === requestId);
        if (!row) return { ok: true, status: 200, text: async () => "[]" };
        Object.assign(row, body);
        return { ok: true, status: 200, text: async () => JSON.stringify([row]) };
      }
    }
    throw new Error(`Unexpected request: ${fetchOptions.method || "GET"} ${url}`);
  };

  return handler(req, res).then(() => ({
    statusCode: res.statusCode,
    headers: res.headers,
    body: res.body ? JSON.parse(res.body) : null,
    state
  })).finally(() => {
    global.fetch = originalFetch;
    Object.entries(env).forEach(([name, value]) => {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    });
  });
}

test("serves public Supabase configuration on a same-origin GET without exposing secrets", async () => {
  const response = await invoke(authConfigHandler, { origin: null });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, {
    supabaseUrl: "https://project.supabase.co",
    anonKey: "test-anon"
  });
});

test("accepts lowercase Supabase key variables for existing deployments", async () => {
  const config = await invoke(authConfigHandler, { origin: null, lowercaseKeys: true });
  assert.equal(config.statusCode, 200);
  assert.equal(config.body.anonKey, "test-anon-lower");

  const state = {
    requests: [{
      id: "22222222-2222-4222-8222-222222222222",
      user_id: teacher.id,
      email: teacher.email,
      status: "approved"
    }]
  };
  const access = await invoke(accessHandler, { method: "GET", state, lowercaseKeys: true });
  assert.equal(access.statusCode, 200);
  assert.deepEqual(state.serviceRoleApiKeys, ["test-service-role-lower"]);
});

test("accepts the existing misspelled Supabase anon key variable", async () => {
  const config = await invoke(authConfigHandler, { origin: null, misspelledAnonKey: true });
  assert.equal(config.statusCode, 200);
  assert.equal(config.body.anonKey, "test-anon-misspelled");
});

test("creates a pending teacher request and returns its current status", async () => {
  const state = { requests: [] };
  const created = await invoke(accessHandler, { method: "POST", state });
  assert.equal(created.statusCode, 201);
  assert.equal(created.body.status, "pending");
  assert.equal(state.requests.length, 1);
  assert.equal(state.requests[0].user_id, teacher.id);

  const current = await invoke(accessHandler, { method: "GET", state });
  assert.equal(current.statusCode, 200);
  assert.deepEqual(current.body, { role: "teacher", status: "pending" });
});

test("restricts access decisions to the owner and records approvals", async () => {
  const state = {
    requests: [{
      id: "22222222-2222-4222-8222-222222222222",
      user_id: teacher.id,
      email: teacher.email,
      status: "pending",
      requested_at: "2025-01-01T00:00:00.000Z"
    }]
  };
  const decision = {
    id: state.requests[0].id,
    status: "approved"
  };
  const denied = await invoke(accessHandler, { method: "PATCH", body: decision, state });
  assert.equal(denied.statusCode, 403);

  const approved = await invoke(accessHandler, {
    method: "PATCH",
    body: decision,
    state,
    user: owner
  });
  assert.equal(approved.statusCode, 200);
  assert.equal(state.requests[0].status, "approved");
  assert.equal(state.requests[0].reviewed_by, owner.email);
});

test("rejects access requests without a verified sign-in", async () => {
  const response = await invoke(accessHandler, { authorization: null });
  assert.equal(response.statusCode, 401);
});
