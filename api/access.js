const {
  accessTableRequest,
  authenticate,
  getAccessRequest,
  getConfig,
  isAllowedOrigin,
  sendJson
} = require("./_lib/access.js");

function readBody(req) {
  if (req.body && typeof req.body === "object" && !Array.isArray(req.body)) return req.body;
  if (typeof req.body === "string") {
    try {
      const body = JSON.parse(req.body);
      return body && typeof body === "object" && !Array.isArray(body) ? body : null;
    } catch (error) {
      return null;
    }
  }
  return null;
}

async function listOwnerRequests(config) {
  const rows = await accessTableRequest(config, {
    select: "id,user_id,email,status,requested_at,reviewed_at,reviewed_by",
    order: "requested_at.desc",
    limit: "100"
  });
  if (!Array.isArray(rows)) throw new Error("The access-request database returned an invalid response.");
  return rows;
}

async function saveRequest(config, current, user) {
  const request = {
    email: user.email,
    status: "pending",
    requested_at: new Date().toISOString(),
    reviewed_at: null,
    reviewed_by: null
  };
  if (current) {
    const rows = await accessTableRequest(config, {
      id: `eq.${current.id}`,
      select: "id,user_id,email,status,requested_at,reviewed_at,reviewed_by"
    }, "PATCH", request, "return=representation");
    if (!Array.isArray(rows) || !rows[0]) throw new Error("The access request could not be updated.");
    return rows[0];
  }

  const rows = await accessTableRequest(config, {}, "POST", {
    ...request,
    user_id: user.id
  }, "return=representation");
  if (!Array.isArray(rows) || !rows[0]) throw new Error("The access request could not be created.");
  return rows[0];
}

async function reviewRequest(config, requestId, status, owner) {
  const rows = await accessTableRequest(config, {
    id: `eq.${requestId}`,
    select: "id,user_id,email,status,requested_at,reviewed_at,reviewed_by",
    limit: "1"
  });
  if (!Array.isArray(rows)) throw new Error("The access-request database returned an invalid response.");
  const current = rows[0];
  if (!current) return { error: "not_found" };
  if (status === "revoked" && current.status !== "approved") return { error: "invalid_state" };
  if ((status === "approved" || status === "denied") && current.status !== "pending") {
    return { error: "invalid_state" };
  }

  const updatedRows = await accessTableRequest(config, {
    id: `eq.${requestId}`,
    select: "id,user_id,email,status,requested_at,reviewed_at,reviewed_by"
  }, "PATCH", {
    status,
    reviewed_at: new Date().toISOString(),
    reviewed_by: owner.email
  }, "return=representation");
  if (!Array.isArray(updatedRows) || !updatedRows[0]) {
    throw new Error("The access request could not be updated.");
  }
  return { request: updatedRows[0] };
}

module.exports = async function handler(req, res) {
  if (!isAllowedOrigin(req, res)) {
    return sendJson(res, 403, { error: "This site is not allowed to manage teacher access." });
  }
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  if (!["GET", "POST", "PATCH"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST, PATCH, OPTIONS");
    return sendJson(res, 405, { error: "Use GET, POST, or PATCH to manage access." });
  }

  let config;
  try {
    config = getConfig();
  } catch (error) {
    console.error("Teacher access configuration is incomplete:", error.message);
    return sendJson(res, 503, { error: "Teacher access is not configured. Ask the application owner to finish setup." });
  }

  const user = await authenticate(req, res, config);
  if (!user) return;
  const isOwner = user.email === config.ownerEmail;

  try {
    if (req.method === "GET") {
      if (isOwner) {
        return sendJson(res, 200, { role: "owner", requests: await listOwnerRequests(config) });
      }
      const request = await getAccessRequest(config, user.id);
      return sendJson(res, 200, {
        role: "teacher",
        status: request ? request.status : "not_requested"
      });
    }

    if (req.method === "POST") {
      if (isOwner) return sendJson(res, 200, { role: "owner", status: "approved" });
      const current = await getAccessRequest(config, user.id);
      if (current && (current.status === "pending" || current.status === "approved")) {
        return sendJson(res, 200, { role: "teacher", status: current.status });
      }
      const request = await saveRequest(config, current, user);
      return sendJson(res, 201, { role: "teacher", status: request.status });
    }

    if (!isOwner) {
      return sendJson(res, 403, { error: "Only the application owner can approve or revoke access." });
    }
    const body = readBody(req);
    if (!body || typeof body.id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id) ||
        !["approved", "denied", "revoked"].includes(body.status)) {
      return sendJson(res, 400, { error: "Provide a valid access request and decision." });
    }
    const result = await reviewRequest(config, body.id, body.status, user);
    if (result.error === "not_found") {
      return sendJson(res, 404, { error: "That access request was not found." });
    }
    if (result.error === "invalid_state") {
      return sendJson(res, 409, { error: "That request can no longer receive this decision." });
    }
    return sendJson(res, 200, { request: result.request });
  } catch (error) {
    console.error("Teacher access operation failed:", error.message);
    return sendJson(res, 502, { error: "Could not update teacher access. Please try again." });
  }
};
