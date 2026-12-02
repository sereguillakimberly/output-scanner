# CanvasCheck

CanvasCheck is a static output-review interface with a Vercel serverless API for AI-assisted visual reviews.

## Deploy the AI scanner

GitHub Pages only serves static files and cannot run the protected APIs. Deploy the frontend and API together on Vercel:

1. Import `sereguillakimberly/output-scanner` in Vercel.
2. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey).
3. Create a Supabase project and run [`supabase/teacher_access_requests.sql`](./supabase/teacher_access_requests.sql) in its SQL Editor.
4. In Supabase **Authentication > URL Configuration**, set the Vercel site URL and add the Vercel URL (and any production custom domain) to the allowed redirect URLs. Configure email delivery/SMTP if teachers will sign in by magic link.
5. In the Vercel project's **Settings > Environment Variables**, add:
   - `GEMINI_API_KEY` with the Google AI Studio key.
   - `SUPABASE_URL` with the Supabase project URL.
   - `SUPABASE_ANON_KEY` with the Supabase publishable/anon key.
   - `SUPABASE_SERVICE_ROLE_KEY` with the service-role key. Keep this key server-side; never add it to HTML or JavaScript.
   - `OWNER_EMAIL` with the application owner's exact Supabase sign-in email.
   The server also accepts the lowercase aliases `supabase_anon_key` and `supabase_service_role_key`, and the misspelled `SUPABSE_ANON_KEY`, for existing deployments; use the uppercase names above for new deployments.
6. Optionally set `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite`, which supports image input and has a free tier).
7. Deploy or redeploy. Use the resulting Vercel URL so the page and all `/api/*` endpoints share the same origin.

The teacher sign-in and approval APIs are same-origin; GitHub Pages cannot host the protected application. Keep `SUPABASE_SERVICE_ROLE_KEY` out of client code and do not share it. The owner must sign in with the exact email configured in `OWNER_EMAIL`; that account is exempt from the approval queue.

To enable Google sign-in, create an OAuth 2.0 Web application client in Google Cloud. Add `https://<project-ref>.supabase.co/auth/v1/callback` as an authorized redirect URI, then enable Google under Supabase **Authentication > Providers** and enter the client ID and secret there. Keep the client secret out of the repository and client code.

Teachers can sign in with Google or email magic links. Their first sign-in creates a pending access request; the owner can approve or deny it from the in-app **Teacher access** panel. Approved teachers can be revoked there. A denied or revoked teacher can submit a new request. The API checks approval on every AI review, not only in the browser.

Gemini free-tier quotas and model availability are subject to Google's limits and terms. The endpoint accepts at most five requests per minute per IP per warm server instance; that in-memory limit is best-effort, not a substitute for provider limits or platform-level abuse protection.

## Review behavior and privacy

On request, the browser resizes an uploaded image to at most 2,048 pixels on its longest side and sends it, the optional description and class theme, and the rubric to Google's Gemini API through the server-side endpoint. The API key is never sent to the browser. On Google's free tier, submitted content may be used to improve Google's products; do not submit confidential work unless your organization's policies permit this processing. See [Gemini API pricing and tier terms](https://ai.google.dev/gemini-api/docs/pricing).

Reviews use category-specific guidance and ask for evidence from the submitted work for each criterion. Unreadable image text is treated as uncertain rather than guessed. Scores and suggestions are estimates and may be mistaken; they should support, not replace, a teacher's judgment.

Scores use evidence-based achievement bands rather than treating 50 as a neutral default. Scores below 60 are reserved for substantial gaps against a criterion; there is no forced minimum when work genuinely misses the requirement.

Essay mode accepts up to 10,000 characters and requires both the student's text and a teacher-entered class theme. Teachers may also enter the essay question or assignment prompt; when supplied, the review checks whether the essay answers it as well as assessing theme relevance. Essay scoring criteria are saved separately from the visual/drawing rubric. Essay reviews cover grammar, sentence and paragraph organization, clarity, question response, and theme relevance, then provide specific suggested revisions. Teachers can scan a page image into editable essay text; the image is sent to Gemini for transcription and is not included in the essay review. Voice dictation uses the browser's speech-recognition service, which may process audio; only recognized text is sent to Gemini for review. This is live dictation, not an audio recording, and CanvasCheck does not save audio.
