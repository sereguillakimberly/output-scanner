const { getConfig, isAllowedOrigin, sendJson } = require("./_lib/access.js");

module.exports = async function handler(req, res) {
  if (!isAllowedOrigin(req, res, "GET, OPTIONS")) {
    return sendJson(res, 403, { error: "This site is not allowed to use teacher sign-in." });
  }
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, OPTIONS");
    return sendJson(res, 405, { error: "Use GET to load sign-in configuration." });
  }

  try {
    const config = getConfig();
    return sendJson(res, 200, {
      supabaseUrl: config.supabaseUrl,
      anonKey: config.anonKey
    });
  } catch (error) {
    console.error("Teacher sign-in configuration is incomplete:", error.message);
    return sendJson(res, 503, {
      error: "Secure teacher sign-in is not configured. Ask the application owner to finish setup."
    });
  }
};
