function sendJson(res, status, value) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(value));
}

function firstHeader(value) {
  return Array.isArray(value) ? value[0] : value;
}

function isAllowedOrigin(req, res, methods = "GET, POST, PATCH, OPTIONS") {
  const origin = req.headers.origin;
  if (typeof origin !== "string") return ["GET", "HEAD"].includes(req.method);

  const configuredOrigins = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean);
  const protocol = firstHeader(req.headers["x-forwarded-proto"]) || "https";
  const host = firstHeader(req.headers.host);
  const sameOrigin = host ? `${protocol}://${host}` : "";
  const allowed = origin === sameOrigin || configuredOrigins.includes(origin);

  if (allowed) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", methods);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Max-Age", "600");
    res.setHeader("Vary", "Origin");
  }
  return allowed;
}

function getConfig() {
  const rawUrl = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.supabase_anon_key || process.env.SUPABSE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.supabase_service_role_key;
  const ownerEmail = process.env.OWNER_EMAIL;
  if (!rawUrl || !anonKey || !serviceRoleKey || !ownerEmail || !ownerEmail.trim()) {
    throw new Error("SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, and OWNER_EMAIL must be configured.");
  }

  const parsedUrl = new URL(rawUrl);
  if (parsedUrl.protocol !== "https:") {
    throw new Error("SUPABASE_URL must use HTTPS.");
  }

  return {
    supabaseUrl: parsedUrl.origin,
    anonKey,
    serviceRoleKey,
    ownerEmail: ownerEmail.trim().toLowerCase()
  };
}

async function authenticate(req, res, config) {
  const authorization = firstHeader(req.headers.authorization);
  const match = typeof authorization === "string" &&
    /^Bearer ([A-Za-z0-9._~-]{1,8192})$/.exec(authorization);
  if (!match) {
    sendJson(res, 401, { error: "Sign in to continue." });
    return null;
  }

  let response;
  try {
    response = await fetch(`${config.supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${match[1]}`
      }
    });
  } catch (error) {
    console.error("Supabase authentication request failed:", error.message);
    sendJson(res, 502, { error: "Could not verify your sign-in. Please try again." });
    return null;
  }

  if (response.status === 401 || response.status === 403) {
    sendJson(res, 401, { error: "Your sign-in has expired. Sign in again." });
    return null;
  }
  if (!response.ok) {
    console.error("Supabase authentication returned status", response.status);
    sendJson(res, 502, { error: "Could not verify your sign-in. Please try again." });
    return null;
  }

  let user;
  try {
    user = await response.json();
  } catch (error) {
    console.error("Supabase returned an unreadable user response.");
    sendJson(res, 502, { error: "Could not verify your sign-in. Please try again." });
    return null;
  }
  if (!user || typeof user.id !== "string" || typeof user.email !== "string" || !user.email.trim() ||
      typeof user.email_confirmed_at !== "string" || !user.email_confirmed_at.trim()) {
    sendJson(res, 401, { error: "Sign in with an email address that has been confirmed." });
    return null;
  }
  return { id: user.id, email: user.email.trim().toLowerCase() };
}

async function accessTableRequest(config, query, method, value, prefer) {
  const url = new URL("/rest/v1/teacher_access_requests", config.supabaseUrl);
  Object.entries(query || {}).forEach(([name, parameter]) => {
    url.searchParams.set(name, parameter);
  });
  const headers = {
    apikey: config.serviceRoleKey,
    Authorization: `Bearer ${config.serviceRoleKey}`,
    "Content-Type": "application/json"
  };
  if (prefer) headers.Prefer = prefer;

  let response;
  try {
    response = await fetch(url.toString(), {
      method: method || "GET",
      headers,
      body: value === undefined ? undefined : JSON.stringify(value)
    });
  } catch (error) {
    console.error("Supabase access database request failed:", error.message);
    throw new Error("The access-request database could not be reached.");
  }

  let payload = null;
  try {
    const text = await response.text();
    if (text) payload = JSON.parse(text);
  } catch (error) {
    console.error("Supabase returned an unreadable access database response.");
    throw new Error("The access-request database returned an unreadable response.");
  }
  if (!response.ok) {
    console.error("Supabase access database returned status", response.status);
    throw new Error("The access-request database could not complete the request.");
  }
  return payload;
}

async function getAccessRequest(config, userId) {
  const rows = await accessTableRequest(config, {
    select: "id,user_id,email,status,requested_at,reviewed_at,reviewed_by",
    user_id: `eq.${userId}`,
    limit: "1"
  });
  if (!Array.isArray(rows)) throw new Error("The access-request database returned an invalid response.");
  return rows[0] || null;
}

async function requireApprovedUser(req, res, config) {
  const user = await authenticate(req, res, config);
  if (!user) return null;
  if (user.email === config.ownerEmail) return { user, isOwner: true };

  let request;
  try {
    request = await getAccessRequest(config, user.id);
  } catch (error) {
    console.error("Could not check teacher access:", error.message);
    sendJson(res, 502, { error: "Could not check application access. Please try again." });
    return null;
  }
  if (!request || request.status !== "approved") {
    sendJson(res, 403, { error: "Owner approval is required before you can use the application." });
    return null;
  }
  return { user, isOwner: false };
}

module.exports = {
  accessTableRequest,
  authenticate,
  firstHeader,
  getAccessRequest,
  getConfig,
  isAllowedOrigin,
  requireApprovedUser,
  sendJson
};
