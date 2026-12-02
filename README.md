# CanvasCheck

CanvasCheck is a static output-review interface with a Vercel serverless API for AI-assisted visual reviews.

## Deploy the AI scanner

GitHub Pages only serves static files and cannot run the protected AI endpoint. Deploy this repository to Vercel:

1. Import `sereguillakimberly/output-scanner` in Vercel.
2. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey).
3. In the Vercel project's **Settings > Environment Variables**, add `GEMINI_API_KEY` with that key. Keep it server-side; never add it to HTML or JavaScript.
4. Optionally set `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite`, which supports image input and has a free tier).
5. Deploy or redeploy. Use the resulting Vercel URL so the page and `/api/analyze` share the same origin.

If you keep GitHub Pages as the frontend, set `ALLOWED_ORIGINS` in Vercel to the exact frontend origin (for example `https://sereguillakimberly.github.io`), set the `analysis-api-url` meta tag in `index.html` to the Vercel endpoint URL ending in `/api/analyze`, and redeploy both projects. If using both the Vercel frontend and GitHub Pages, list both origins separated by commas.

Gemini free-tier quotas and model availability are subject to Google's limits and terms. The endpoint accepts at most five requests per minute per IP per warm server instance; that in-memory limit is best-effort, not a substitute for provider limits or platform-level abuse protection.

## Review behavior and privacy

On request, the browser resizes an uploaded image to at most 2,048 pixels on its longest side and sends it, the optional description and class theme, and the rubric to Google's Gemini API through the server-side endpoint. The API key is never sent to the browser. On Google's free tier, submitted content may be used to improve Google's products; do not submit confidential work unless your organization's policies permit this processing. See [Gemini API pricing and tier terms](https://ai.google.dev/gemini-api/docs/pricing).

Reviews use category-specific guidance and ask for evidence from the submitted work for each criterion. Unreadable image text is treated as uncertain rather than guessed. Scores and suggestions are estimates and may be mistaken; they should support, not replace, a teacher's judgment.

Scores use evidence-based achievement bands rather than treating 50 as a neutral default. Scores below 60 are reserved for substantial gaps against a criterion; there is no forced minimum when work genuinely misses the requirement.

Essay mode accepts up to 10,000 characters and requires both the student's text and a teacher-entered class theme. Teachers may also enter the essay question or assignment prompt; when supplied, the review checks whether the essay answers it as well as assessing theme relevance. Essay scoring criteria are saved separately from the visual/drawing rubric. Essay reviews cover grammar, sentence and paragraph organization, clarity, question response, and theme relevance, then provide specific suggested revisions. Teachers can scan a page image into editable essay text; the image is sent to Gemini for transcription and is not included in the essay review. Voice dictation uses the browser's speech-recognition service, which may process audio; only recognized text is sent to Gemini for review. This is live dictation, not an audio recording, and CanvasCheck does not save audio.
