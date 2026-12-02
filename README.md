# CanvasCheck

CanvasCheck is a static output-review interface with a Vercel serverless API for AI-assisted visual reviews.

## Deploy the AI scanner

GitHub Pages only serves static files and cannot run the protected AI endpoint. Deploy this repository to Vercel:

1. Import `sereguillakimberly/output-scanner` in Vercel.
2. In the Vercel project's **Settings > Environment Variables**, add `OPENAI_API_KEY` with your OpenAI API key. Keep it server-side; never add it to HTML or JavaScript.
3. Optionally set `OPENAI_MODEL` (defaults to `gpt-4.1`).
4. Deploy or redeploy. Use the resulting Vercel URL so the page and `/api/analyze` share the same origin.

If you keep GitHub Pages as the frontend, set `ALLOWED_ORIGINS` in Vercel to the exact frontend origin (for example `https://sereguillakimberly.github.io`), set the `analysis-api-url` meta tag in `index.html` to the Vercel endpoint URL ending in `/api/analyze`, and redeploy both projects. If using both the Vercel frontend and GitHub Pages, list both origins separated by commas.

Set usage limits for the OpenAI project. The endpoint accepts at most five requests per minute per IP per warm server instance; that in-memory limit is best-effort, not a substitute for provider billing limits or platform-level abuse protection.

## Review behavior and privacy

On request, the browser resizes an uploaded image and sends it, the optional description and class theme, and the rubric to the OpenAI API through the server-side endpoint. The API key is never sent to the browser. The endpoint requests non-stored Responses API output (`store: false`). Do not submit confidential work unless your organization's policies permit this processing.

The AI reviews composition, hierarchy, spacing, readability, theme fit, and visible colors. Its scores and suggestions are estimates and may be mistaken; they should support, not replace, a teacher's judgment.
