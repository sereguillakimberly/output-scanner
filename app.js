const fileInput = document.getElementById("fileInput");
const browseButton = document.getElementById("browseButton");
const replaceButton = document.getElementById("replaceButton");
const dropZone = document.getElementById("dropZone");
const uploadEmpty = document.getElementById("uploadEmpty");
const previewWrap = document.getElementById("previewWrap");
const previewImage = document.getElementById("previewImage");
const textInput = document.getElementById("textInput");
const textLabel = document.getElementById("textLabel");
const charLimit = document.getElementById("charLimit");
const aiDisclosure = document.getElementById("aiDisclosure");
const defaultAiDisclosure = aiDisclosure.textContent;
const themeInput = document.getElementById("themeInput");
const themeHelp = document.getElementById("themeHelp");
const uploadCard = document.querySelector(".upload-card");
const categoryCard = document.querySelector(".category-card");
const essayQuestionInput = document.getElementById("essayQuestionInput");
const essayScanInput = document.getElementById("essayScanInput");
const essayCameraScanButton = document.getElementById("essayCameraScanButton");
const essayPhotoScanButton = document.getElementById("essayPhotoScanButton");
const essayVoiceInputButton = document.getElementById("essayVoiceInputButton");
const essayToolStatus = document.getElementById("essayToolStatus");
const saveThemeButton = document.getElementById("saveThemeButton");
const charCount = document.getElementById("charCount");
const clearButton = document.getElementById("clearButton");
const checkButton = document.getElementById("checkButton");
const categoryGrid = document.getElementById("categoryGrid");
const toast = document.getElementById("toast");
const analysisApiUrl = document.querySelector('meta[name="analysis-api-url"]').content || "/api/analyze";
const rubricDialog = document.getElementById("rubricDialog");
const rubricRows = document.getElementById("rubricRows");
const rubricForm = document.getElementById("rubricForm");
const rubricError = document.getElementById("rubricError");
const cameraDialog = document.getElementById("cameraDialog");
const cameraPreview = document.getElementById("cameraPreview");
const cameraOrientationButtons = [...document.querySelectorAll(".camera-orientation button")];
const cameraVideo = document.getElementById("cameraVideo");
const cameraCanvas = document.getElementById("cameraCanvas");
const cameraStatus = document.getElementById("cameraStatus");
const cameraButton = document.getElementById("cameraButton");
const captureButton = document.getElementById("captureButton");

let cameraStream = null;
let cameraCaptureMode = "capture";
let speechRecognition = null;
let discardSpeechTranscript = false;
let essayScanController = null;
let authClient = null;
let authSession = null;
let authStateSequence = 0;

const defaultRubric = [
  { name: "Clarity", points: 25 },
  { name: "Relevance", points: 25 },
  { name: "Readability", points: 25 },
  { name: "Visual impact", points: 25 }
];
const essayDefaultRubric = [
  { name: "Grammar & mechanics", points: 25 },
  { name: "Sentence organization", points: 20 },
  { name: "Question response", points: 20 },
  { name: "Theme relevance", points: 20 },
  { name: "Clarity & coherence", points: 15 }
];
const MAX_DESCRIPTION_LENGTH = 500;
const MAX_ESSAY_LENGTH = 10000;
const MAX_ESSAY_QUESTION_LENGTH = 1000;

let selectedCategory = "Infographic";
let hasImage = false;
let rubric = loadRubric(selectedCategory);
themeInput.value = loadTheme();

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function updateCheckState() {
  const isEssay = selectedCategory === "Essay";
  const descriptionLimit = isEssay ? MAX_ESSAY_LENGTH : MAX_DESCRIPTION_LENGTH;
  const hasValidInput = isEssay
    ? Boolean(textInput.value.trim())
    : hasImage || Boolean(textInput.value.trim());
  checkButton.disabled = !hasValidInput || textInput.value.length > descriptionLimit ||
    (isEssay && (!themeInput.value.trim() || essayQuestionInput.value.length > MAX_ESSAY_QUESTION_LENGTH));
}

function updateCategoryControls() {
  const isEssay = selectedCategory === "Essay";
  const descriptionLimit = isEssay ? MAX_ESSAY_LENGTH : MAX_DESCRIPTION_LENGTH;
  textInput.maxLength = descriptionLimit;
  charLimit.textContent = descriptionLimit;
  textLabel.textContent = isEssay ? "Paste the student's essay" : "Paste slogan or description";
  textInput.placeholder = isEssay
    ? "Paste the full essay here (up to 10,000 characters)..."
    : "Type or paste the text you want to check...";
  uploadCard.classList.toggle("essay-mode", isEssay);
  categoryCard.classList.toggle("essay-mode", isEssay);
  themeHelp.textContent = isEssay
    ? "A class theme is required to assess essay relevance."
    : "Saved in this browser and included in the AI review when set.";
  aiDisclosure.textContent = isEssay
    ? "Essay text, any essay question, class theme, and essay rubric are sent to Google's Gemini API for review. Scanned page images are sent for text extraction. Voice audio may be processed by your browser's speech service; only recognized text is sent to Gemini for review. On Google's free tier, submitted content may be used to improve Google's products. Avoid sensitive or confidential work."
    : defaultAiDisclosure;
  updateCheckState();
}

function validRubric(value) {
  return Array.isArray(value) && value.length > 0 && value.length <= 8 &&
    new Set(value.map(item => item && typeof item.name === "string" ? item.name.trim().toLowerCase() : "")).size === value.length &&
    value.every(item =>
      item && typeof item.name === "string" && item.name.trim().length > 0 &&
      Number.isInteger(item.points) && item.points >= 1 && item.points <= 100
    );
}

function rubricStorageKey(category) {
  return category === "Essay" ? "canvascheck-essay-rubric" : "canvascheck-rubric";
}

function loadRubric(category) {
  const fallbackRubric = category === "Essay" ? essayDefaultRubric : defaultRubric;
  try {
    const saved = localStorage.getItem(rubricStorageKey(category));
    if (!saved) return fallbackRubric.map(item => ({ ...item }));
    const parsed = JSON.parse(saved);
    if (validRubric(parsed)) return parsed;
    showToast("Saved rubric was invalid. The default rubric is loaded.");
  } catch (error) {
    showToast("Could not load the saved rubric. The default rubric is loaded.");
  }
  return fallbackRubric.map(item => ({ ...item }));
}

function loadTheme() {
  try {
    return localStorage.getItem("canvascheck-theme") || "";
  } catch (error) {
    showToast("Could not load the saved theme from this browser.");
    return "";
  }
}

function saveTheme(showConfirmation = true) {
  const theme = themeInput.value.trim();
  try {
    localStorage.setItem("canvascheck-theme", theme);
    if (showConfirmation) showToast(theme ? "Class theme saved in this browser." : "Class theme cleared.");
    return true;
  } catch (error) {
    showToast("Could not save the theme. It will apply to this check only.");
    return false;
  }
}

function updateRubricSummary() {
  const total = rubric.reduce((sum, item) => sum + item.points, 0);
  const rubricType = selectedCategory === "Essay" ? "Essay" : "Visual";
  document.getElementById("rubricSummary").textContent =
    `${rubricType} rubric · ${rubric.length} criteria · ${total} total points`;
}

function updateEditorTotal() {
  const total = [...rubricRows.querySelectorAll(".rubric-points")]
    .reduce((sum, input) => sum + (Number(input.value) || 0), 0);
  document.getElementById("rubricTotal").textContent = total;
  const removeButtons = rubricRows.querySelectorAll(".remove-criterion-button");
  removeButtons.forEach(button => { button.disabled = removeButtons.length === 1; });
  document.getElementById("addCriterionButton").disabled = rubricRows.children.length >= 8;
}

function addRubricRow(item = { name: "", points: 10 }) {
  const row = document.createElement("div");
  row.className = "rubric-row";

  const nameInput = document.createElement("input");
  nameInput.className = "rubric-name";
  nameInput.type = "text";
  nameInput.maxLength = 60;
  nameInput.required = true;
  nameInput.value = item.name;
  nameInput.placeholder = "e.g. Message clarity";
  nameInput.setAttribute("aria-label", "Criterion name");

  const pointsInput = document.createElement("input");
  pointsInput.className = "rubric-points";
  pointsInput.type = "number";
  pointsInput.min = "1";
  pointsInput.max = "100";
  pointsInput.step = "1";
  pointsInput.required = true;
  pointsInput.value = item.points;
  pointsInput.setAttribute("aria-label", `Maximum points for ${item.name || "criterion"}`);

  const removeButton = document.createElement("button");
  removeButton.className = "remove-criterion-button";
  removeButton.type = "button";
  removeButton.textContent = "Remove";
  removeButton.setAttribute("aria-label", `Remove ${item.name || "criterion"}`);

  row.append(nameInput, pointsInput, removeButton);
  rubricRows.append(row);
}

function openRubricEditor() {
  const isEssay = selectedCategory === "Essay";
  document.getElementById("rubricDialogTitle").textContent =
    isEssay ? "Edit essay scoring rubric" : "Edit visual scoring rubric";
  document.getElementById("rubricDialogDescription").textContent = isEssay
    ? "Set the essay criteria and maximum points. This rubric is saved separately from the visual and drawing rubric."
    : "Set the visual criteria and maximum points. This rubric is saved separately from the essay rubric.";
  rubricRows.replaceChildren();
  rubric.forEach(item => addRubricRow(item));
  rubricError.hidden = true;
  updateEditorTotal();
  rubricDialog.showModal();
}

function handleFile(file) {
  if (!file) return;
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    showToast("Please choose a PNG, JPG, or WEBP image.");
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    showToast("That file is larger than 10 MB.");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    previewImage.src = reader.result;
    uploadEmpty.hidden = true;
    previewWrap.hidden = false;
    hasImage = true;
    updateCheckState();
  };
  reader.readAsDataURL(file);
}

browseButton.addEventListener("click", () => fileInput.click());
replaceButton.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => handleFile(fileInput.files[0]));

function stopCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
  }
  cameraVideo.srcObject = null;
  captureButton.disabled = true;
}

async function openCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    cameraCaptureMode = "capture";
    showToast("Camera access is not supported by this browser.");
    return;
  }
  cameraStatus.textContent = "Requesting camera access...";
  captureButton.disabled = true;
  cameraDialog.showModal();

  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1920 } },
      audio: false
    });
    cameraVideo.srcObject = cameraStream;
    await cameraVideo.play();
    const videoTrack = cameraStream.getVideoTracks()[0];
    const settings = videoTrack && typeof videoTrack.getSettings === "function"
      ? videoTrack.getSettings()
      : {};
    const resolution = settings.width && settings.height
      ? `Camera ready at ${settings.width} x ${settings.height}. `
      : "";
    const instructions = cameraCaptureMode === "scan-text"
      ? "Frame the writing clearly, then capture to scan the text."
      : "Keep the entire output in view, hold steady, and use good light.";
    cameraStatus.textContent = `${resolution}${instructions}`;
    captureButton.disabled = false;
  } catch (error) {
    stopCamera();
    cameraCaptureMode = "capture";
    const denied = error.name === "NotAllowedError" || error.name === "SecurityError";
    cameraStatus.textContent = denied
      ? "Camera permission was denied. Allow camera access in browser settings."
      : "Could not start the camera. Check that it is available and not in use.";
  }
}

function closeCamera() {
  cameraCaptureMode = "capture";
  stopCamera();
  cameraDialog.close();
}

cameraButton.addEventListener("click", openCamera);
cameraOrientationButtons.forEach(button => {
  button.addEventListener("click", () => {
    cameraPreview.dataset.orientation = button.dataset.orientation;
    cameraOrientationButtons.forEach(option => {
      option.setAttribute("aria-pressed", String(option === button));
    });
  });
});
captureButton.addEventListener("click", () => {
  if (!cameraVideo.videoWidth || !cameraVideo.videoHeight) return;
  cameraCanvas.width = cameraVideo.videoWidth;
  cameraCanvas.height = cameraVideo.videoHeight;
  const context = cameraCanvas.getContext("2d");
  context.drawImage(cameraVideo, 0, 0, cameraCanvas.width, cameraCanvas.height);
  cameraCanvas.toBlob(blob => {
    if (!blob) {
      showToast("Could not capture the image. Please try again.");
      return;
    }
    const file = new File([blob], `camera-capture-${Date.now()}.jpg`, { type: "image/jpeg" });
    const shouldTranscribe = cameraCaptureMode === "scan-text";
    closeCamera();
    if (shouldTranscribe) void transcribeEssayImage(file);
    else handleFile(file);
  }, "image/jpeg", 0.95);
});
document.getElementById("cameraDialogClose").addEventListener("click", closeCamera);
document.getElementById("cameraCancelButton").addEventListener("click", closeCamera);
cameraDialog.addEventListener("cancel", event => {
  event.preventDefault();
  closeCamera();
});

["dragenter", "dragover"].forEach(name => {
  dropZone.addEventListener(name, event => {
    event.preventEvent?.();
    event.preventDefault();
    dropZone.classList.add("dragging");
  });
});
["dragleave", "drop"].forEach(name => {
  dropZone.addEventListener(name, event => {
    event.preventDefault();
    dropZone.classList.remove("dragging");
  });
});
dropZone.addEventListener("drop", event => handleFile(event.dataTransfer.files[0]));

textInput.addEventListener("input", () => {
  charCount.textContent = textInput.value.length;
  updateCheckState();
});

essayCameraScanButton.addEventListener("click", () => {
  if (selectedCategory !== "Essay") return;
  cameraCaptureMode = "scan-text";
  cameraButton.click();
});
essayPhotoScanButton.addEventListener("click", () => {
  if (selectedCategory === "Essay") essayScanInput.click();
});
essayScanInput.addEventListener("change", () => {
  const file = essayScanInput.files[0];
  essayScanInput.value = "";
  if (file && selectedCategory === "Essay") void transcribeEssayImage(file);
});
essayVoiceInputButton.addEventListener("click", toggleVoiceInput);

themeInput.addEventListener("input", updateCheckState);
essayQuestionInput.addEventListener("input", updateCheckState);
saveThemeButton.addEventListener("click", () => saveTheme());

clearButton.addEventListener("click", () => {
  stopVoiceInput(true);
  cancelEssayScan();
  stopCamera();
  fileInput.value = "";
  essayScanInput.value = "";
  previewImage.removeAttribute("src");
  previewWrap.hidden = true;
  uploadEmpty.hidden = false;
  textInput.value = "";
  charCount.textContent = "0";
  essayToolStatus.textContent = "";
  hasImage = false;
  updateCheckState();
  document.getElementById("emptyResult").hidden = false;
  document.getElementById("scoreContent").hidden = true;
  document.getElementById("statusBadge").textContent = "Waiting";
  document.getElementById("statusBadge").classList.remove("complete");
});

categoryGrid.addEventListener("click", event => {
  const button = event.target.closest(".category");
  if (!button) return;
  if (selectedCategory === "Essay" && button.dataset.category !== "Essay") {
    stopVoiceInput(true);
    cancelEssayScan();
  }
  categoryGrid.querySelectorAll(".category").forEach(item => item.classList.remove("active"));
  button.classList.add("active");
  selectedCategory = button.dataset.category;
  rubric = loadRubric(selectedCategory);
  updateRubricSummary();
  updateCategoryControls();
  document.getElementById("emptyResult").hidden = false;
  document.getElementById("scoreContent").hidden = true;
  document.getElementById("statusBadge").textContent = "Waiting";
  document.getElementById("statusBadge").classList.remove("complete");
});

const authGate = document.getElementById("authGate");
const authStatus = document.getElementById("authStatus");
const signInPanel = document.getElementById("signInPanel");
const accessRequestPanel = document.getElementById("accessRequestPanel");
const signInForm = document.getElementById("signInForm");
const signInEmail = document.getElementById("signInEmail");
const sendSignInLinkButton = document.getElementById("sendSignInLinkButton");
const googleSignInButton = document.getElementById("googleSignInButton");
const requestAccessButton = document.getElementById("requestAccessButton");
const accessRequestTitle = document.getElementById("accessRequestTitle");
const accessRequestMessage = document.getElementById("accessRequestMessage");
const retryAccessButton = document.getElementById("retryAccessButton");
const appSidebar = document.getElementById("appSidebar");
const appWorkspace = document.getElementById("appWorkspace");
const accountStrip = document.getElementById("accountStrip");
const accountEmail = document.getElementById("accountEmail");
const signOutButton = document.getElementById("signOutButton");
const ownerAccessPanel = document.getElementById("ownerAccessPanel");
const ownerQueueStatus = document.getElementById("ownerQueueStatus");
const accessApiUrl = "/api/access";

async function callAccessApi(method, body) {
  if (!authSession || !authSession.access_token) {
    throw new Error("Your sign-in has expired. Sign in again to continue.");
  }
  const headers = { Authorization: `Bearer ${authSession.access_token}` };
  const options = { method, headers };
  if (body) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(accessApiUrl, options);
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(payload && payload.error ? payload.error : "Could not check application access.");
  }
  return payload;
}

function updateAccountDisplay(session, role) {
  const email = session.user.email || "Teacher";
  accountEmail.textContent = email;
  accountStrip.hidden = false;
  document.getElementById("profileName").textContent =
    session.user.user_metadata && session.user.user_metadata.full_name
      ? session.user.user_metadata.full_name
      : email;
  document.getElementById("profileRole").textContent = role === "owner" ? "Owner" : "Teacher";
  document.getElementById("profileAvatar").textContent = email.charAt(0).toUpperCase();
}

function renderAccessRow(container, request, actions) {
  const row = document.createElement("article");
  row.className = "access-request-row";
  const info = document.createElement("div");
  info.className = "access-request-info";
  const email = document.createElement("strong");
  email.textContent = request.email;
  const details = document.createElement("small");
  const requestedAt = request.requested_at ? new Date(request.requested_at) : null;
  const requestedLabel = requestedAt && !Number.isNaN(requestedAt.getTime())
    ? requestedAt.toLocaleString()
    : "Request date unavailable";
  details.textContent = `${request.status} · ${requestedLabel}`;
  info.append(email, details);
  row.append(info);
  if (actions && actions.length) {
    const actionGroup = document.createElement("div");
    actionGroup.className = "access-request-actions";
    actions.forEach(action => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = action.label;
      button.dataset.requestId = request.id;
      button.dataset.action = action.status;
      actionGroup.append(button);
    });
    row.append(actionGroup);
  }
  container.append(row);
}

function renderAccessGroup(container, requests, emptyMessage, actionFactory) {
  container.replaceChildren();
  if (!requests.length) {
    const empty = document.createElement("p");
    empty.className = "auth-status";
    empty.textContent = emptyMessage;
    container.append(empty);
    return;
  }
  requests.forEach(request => renderAccessRow(container, request, actionFactory(request)));
}

function renderOwnerQueue(requests) {
  const pending = requests.filter(request => request.status === "pending");
  const approved = requests.filter(request => request.status === "approved");
  const inactive = requests.filter(request => request.status === "denied" || request.status === "revoked");
  renderAccessGroup(
    document.getElementById("pendingAccessRequests"),
    pending,
    "No pending requests.",
    () => [
      { label: "Approve", status: "approved" },
      { label: "Deny", status: "denied" }
    ]
  );
  renderAccessGroup(
    document.getElementById("approvedAccessRequests"),
    approved,
    "No approved teachers.",
    () => [{ label: "Revoke", status: "revoked" }]
  );
  renderAccessGroup(
    document.getElementById("inactiveAccessRequests"),
    inactive,
    "No denied or revoked requests.",
    () => []
  );
}

async function renderAuthState(session) {
  const sequence = ++authStateSequence;
  authSession = session;
  ownerQueueStatus.textContent = "";
  if (!session) {
    authGate.hidden = false;
    signInPanel.hidden = false;
    accessRequestPanel.hidden = true;
    ownerAccessPanel.hidden = true;
    appSidebar.hidden = true;
    appWorkspace.hidden = true;
    accountStrip.hidden = true;
    authStatus.textContent = "Sign in with your email to request access.";
    return;
  }

  authGate.hidden = true;
  signInPanel.hidden = true;
  accessRequestPanel.hidden = true;
  appSidebar.hidden = true;
  appWorkspace.hidden = true;
  accountStrip.hidden = false;
  updateAccountDisplay(session, "teacher");
  authStatus.textContent = "Checking your application access...";

  try {
    const access = await callAccessApi("GET");
    if (sequence !== authStateSequence) return;
    if (access.role === "owner") {
      updateAccountDisplay(session, "owner");
      appSidebar.hidden = false;
      appWorkspace.hidden = false;
      ownerAccessPanel.hidden = false;
      renderOwnerQueue(access.requests);
      return;
    }

    ownerAccessPanel.hidden = true;
    if (access.role !== "teacher") throw new Error("The access service returned an invalid response.");
    if (access.status === "approved") {
      updateAccountDisplay(session, "teacher");
      appSidebar.hidden = false;
      appWorkspace.hidden = false;
      return;
    }

    authGate.hidden = false;
    accessRequestPanel.hidden = false;
    if (access.status === "pending") {
      accessRequestTitle.textContent = "Request pending";
      accessRequestMessage.textContent = "Your request has been sent to the application owner. You can use the scanner after it is approved.";
      requestAccessButton.hidden = true;
      retryAccessButton.textContent = "Check approval status";
      retryAccessButton.hidden = false;
    } else {
      accessRequestTitle.textContent = access.status === "not_requested"
        ? "Request application access"
        : "Access not approved";
      accessRequestMessage.textContent = access.status === "not_requested"
        ? "Your email is verified. Request permission from the application owner to use the scanner."
        : "Your previous request is no longer active. You can ask the application owner to review access again.";
      requestAccessButton.textContent = access.status === "not_requested" ? "Request access" : "Request access again";
      requestAccessButton.hidden = false;
      retryAccessButton.hidden = true;
    }
    authStatus.textContent = "";
  } catch (error) {
    if (sequence !== authStateSequence) return;
    authGate.hidden = false;
    signInPanel.hidden = true;
    accessRequestPanel.hidden = false;
    ownerAccessPanel.hidden = true;
    appSidebar.hidden = true;
    appWorkspace.hidden = true;
    accessRequestTitle.textContent = "Could not check access";
    accessRequestMessage.textContent = error.message || "Could not check application access. Please try again.";
    requestAccessButton.hidden = true;
    retryAccessButton.hidden = false;
    authStatus.textContent = "";
  }
}

signInForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!authClient) return;
  sendSignInLinkButton.disabled = true;
  authStatus.textContent = "Sending a secure sign-in link...";
  try {
    const { error } = await authClient.auth.signInWithOtp({
      email: signInEmail.value.trim(),
      options: { emailRedirectTo: window.location.origin, shouldCreateUser: true }
    });
    if (error) throw error;
    authStatus.textContent = "If this email can sign in, a secure link will arrive shortly. Check your inbox and spam folder.";
  } catch (error) {
    authStatus.textContent = error.message || "Could not send a sign-in link. Please try again.";
  } finally {
    sendSignInLinkButton.disabled = false;
  }
});

googleSignInButton.addEventListener("click", async () => {
  if (!authClient) return;
  googleSignInButton.disabled = true;
  authStatus.textContent = "Redirecting to Google...";
  try {
    const { error } = await authClient.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin }
    });
    if (error) throw error;
  } catch (error) {
    authStatus.textContent = error.message || "Could not sign in with Google. Please try again.";
    googleSignInButton.disabled = false;
  }
});

requestAccessButton.addEventListener("click", async () => {
  requestAccessButton.disabled = true;
  try {
    await callAccessApi("POST", {});
    await renderAuthState(authSession);
  } catch (error) {
    accessRequestMessage.textContent = error.message || "Could not submit your access request.";
  } finally {
    requestAccessButton.disabled = false;
  }
});

retryAccessButton.addEventListener("click", async () => {
  retryAccessButton.disabled = true;
  await renderAuthState(authSession);
  retryAccessButton.disabled = false;
});

ownerAccessPanel.addEventListener("click", async event => {
  const button = event.target.closest("button[data-request-id]");
  if (!button) return;
  button.disabled = true;
  ownerQueueStatus.textContent = "Updating teacher access...";
  try {
    await callAccessApi("PATCH", {
      id: button.dataset.requestId,
      status: button.dataset.action
    });
    await renderAuthState(authSession);
    ownerQueueStatus.textContent = "Teacher access updated.";
  } catch (error) {
    ownerQueueStatus.textContent = error.message || "Could not update teacher access.";
    button.disabled = false;
  }
});

signOutButton.addEventListener("click", async () => {
  if (!authClient) return;
  signOutButton.disabled = true;
  try {
    const { error } = await authClient.auth.signOut();
    if (error) throw error;
  } catch (error) {
    authStatus.textContent = error.message || "Could not sign out. Please try again.";
  } finally {
    signOutButton.disabled = false;
  }
});

async function initializeTeacherAccess() {
  try {
    if (!window.supabase || typeof window.supabase.createClient !== "function") {
      throw new Error("The secure sign-in library could not be loaded. Check your internet connection and reload.");
    }
    const response = await fetch("/api/auth-config");
    const config = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(config && config.error ? config.error : "Secure sign-in is not configured.");
    }
    if (!config || typeof config.supabaseUrl !== "string" || typeof config.anonKey !== "string") {
      throw new Error("Secure sign-in returned invalid configuration.");
    }
    authClient = window.supabase.createClient(config.supabaseUrl, config.anonKey, {
      auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true }
    });
    authClient.auth.onAuthStateChange((_event, session) => {
      void renderAuthState(session);
    });
    const { data, error } = await authClient.auth.getSession();
    if (error) throw error;
    sendSignInLinkButton.disabled = false;
    googleSignInButton.disabled = false;
    await renderAuthState(data.session);
  } catch (error) {
    authGate.hidden = false;
    signInPanel.hidden = true;
    accessRequestPanel.hidden = true;
    appSidebar.hidden = true;
    appWorkspace.hidden = true;
    authStatus.textContent = error.message || "Secure teacher sign-in could not be initialized.";
  }
}

void initializeTeacherAccess();

function createAnalysisImage(sourceImage = previewImage) {
  if (sourceImage === previewImage && !hasImage) return Promise.resolve(null);

  return sourceImage.decode().then(async () => {
    const scale = Math.min(1, 2048 / Math.max(sourceImage.naturalWidth, sourceImage.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sourceImage.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(sourceImage.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare the image for analysis.");
    context.drawImage(sourceImage, 0, 0, canvas.width, canvas.height);

    let blob = null;
    for (const quality of [0.82, 0.68, 0.54]) {
      blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
      if (!blob) throw new Error("Could not prepare the image for analysis.");
      if (blob.size <= 2400000) break;
    }
    if (blob.size > 2400000) {
      throw new Error("This image is too detailed to upload safely. Try a smaller image.");
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Could not read the prepared image."));
      reader.readAsDataURL(blob);
    });
  });
}

function appendEssayText(value, source) {
  const text = value.trim();
  if (!text) {
    essayToolStatus.textContent = `No text was recognized from ${source}.`;
    return false;
  }
  const separator = textInput.value && !/\s$/.test(textInput.value) ? "\n" : "";
  const addition = `${separator}${text}`;
  if (textInput.value.length + addition.length > MAX_ESSAY_LENGTH) {
    essayToolStatus.textContent = `The ${source} would exceed the 10,000-character limit. Scan or dictate a shorter section.`;
    return false;
  }
  textInput.value += addition;
  charCount.textContent = textInput.value.length;
  updateCheckState();
  essayToolStatus.textContent = `${source} added. Review and edit the essay text before checking it.`;
  return true;
}

function updateEssayToolAvailability() {
  const scanning = Boolean(essayScanController);
  const dictating = Boolean(speechRecognition);
  essayCameraScanButton.disabled = scanning || dictating;
  essayPhotoScanButton.disabled = scanning || dictating;
  essayVoiceInputButton.disabled = scanning;
}

async function transcribeEssayImage(file) {
  if (essayScanController) return;
  if (speechRecognition) {
    essayToolStatus.textContent = "Stop voice dictation before scanning a page.";
    return;
  }
  const controller = new AbortController();
  essayScanController = controller;
  essayToolStatus.textContent = "Scanning the page for text...";
  updateEssayToolAvailability();
  let imageUrl;
  try {
    imageUrl = URL.createObjectURL(file);
    const sourceImage = new Image();
    sourceImage.src = imageUrl;
    const image = await createAnalysisImage(sourceImage);
    if (controller.signal.aborted) return;
    const { data: sessionData, error: sessionError } = await authClient.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) throw new Error("Your sign-in has expired. Sign in again to continue.");
    const response = await fetch(analysisApiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionData.session.access_token}`
      },
      body: JSON.stringify({ mode: "transcribe", image }),
      signal: controller.signal
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(payload && payload.error
        ? payload.error
        : "The text scanner is unavailable. Check the API deployment and try again.");
    }
    if (!payload || typeof payload.transcription !== "string") {
      throw new Error("The text scanner returned an invalid result. Please try again.");
    }
    if (controller.signal.aborted) return;
    if (selectedCategory !== "Essay") {
      essayToolStatus.textContent = "Essay mode was closed before the scan finished; the scanned text was not added.";
      return;
    }
    appendEssayText(payload.transcription, "Scanned text");
  } catch (error) {
    if (error.name !== "AbortError") {
      essayToolStatus.textContent = error.message || "Text scanning failed. Please try again.";
    }
  } finally {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    if (essayScanController === controller) {
      essayScanController = null;
      updateEssayToolAvailability();
    }
  }
}

function cancelEssayScan() {
  if (!essayScanController) return;
  const controller = essayScanController;
  essayScanController = null;
  controller.abort();
  updateEssayToolAvailability();
}

function finishSpeechRecognition(recognition, transcript, errorMessage) {
  if (speechRecognition === recognition) speechRecognition = null;
  essayVoiceInputButton.setAttribute("aria-pressed", "false");
  essayVoiceInputButton.textContent = "Dictate by voice";
  updateEssayToolAvailability();
  if (discardSpeechTranscript) {
    discardSpeechTranscript = false;
    return;
  }
  if (transcript.trim()) {
    appendEssayText(transcript, "Voice transcript");
  } else if (errorMessage) {
    essayToolStatus.textContent = errorMessage;
  } else {
    essayToolStatus.textContent = "No speech was recognized. Try again in a quiet place.";
  }
}

function stopVoiceInput(discardTranscript = false) {
  if (!speechRecognition) return;
  discardSpeechTranscript = discardSpeechTranscript || discardTranscript;
  try {
    speechRecognition.stop();
  } catch (error) {
    speechRecognition = null;
    essayVoiceInputButton.setAttribute("aria-pressed", "false");
    essayVoiceInputButton.textContent = "Dictate by voice";
    updateEssayToolAvailability();
    if (!discardTranscript) essayToolStatus.textContent = "Could not stop voice dictation. Please try again.";
  }
}

function toggleVoiceInput() {
  if (speechRecognition) {
    essayToolStatus.textContent = "Finishing dictation...";
    stopVoiceInput();
    return;
  }
  if (essayScanController) {
    essayToolStatus.textContent = "Wait for the page scan to finish before dictating.";
    return;
  }

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    essayToolStatus.textContent = "Voice dictation is not supported in this browser. Try a browser with speech recognition or type the text.";
    return;
  }

  let recognition;
  try {
    recognition = new SpeechRecognition();
  } catch (error) {
    essayToolStatus.textContent = "Could not initialize voice dictation. Please try again.";
    return;
  }
  let transcript = "";
  let errorMessage = "";
  discardSpeechTranscript = false;
  recognition.lang = navigator.language || "en-US";
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.onstart = () => {
    essayVoiceInputButton.setAttribute("aria-pressed", "true");
    essayVoiceInputButton.textContent = "Stop dictation";
    essayToolStatus.textContent = "Listening. Read the student's answer aloud; select Stop dictation when finished.";
  };
  recognition.onresult = event => {
    let interim = "";
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const result = event.results[index];
      if (result.isFinal) {
        const separator = transcript && !/\s$/.test(transcript) ? " " : "";
        transcript += `${separator}${result[0].transcript}`;
      }
      else interim += result[0].transcript;
    }
    essayToolStatus.textContent = interim
      ? `Listening... ${interim}`
      : "Listening. Read the student's answer aloud; select Stop dictation when finished.";
  };
  recognition.onerror = event => {
    const messages = {
      "not-allowed": "Microphone permission was denied. Allow microphone access and try again.",
      "service-not-allowed": "The browser speech service is unavailable.",
      network: "The browser speech service could not connect. Check your connection and try again.",
      "no-speech": "No speech was detected. Try again in a quiet place."
    };
    errorMessage = messages[event.error] || `Voice dictation failed (${event.error}).`;
  };
  recognition.onend = () => finishSpeechRecognition(recognition, transcript, errorMessage);
  speechRecognition = recognition;
  updateEssayToolAvailability();
  essayToolStatus.textContent = "Starting voice dictation...";
  try {
    recognition.start();
  } catch (error) {
    speechRecognition = null;
    essayVoiceInputButton.setAttribute("aria-pressed", "false");
    essayVoiceInputButton.textContent = "Dictate by voice";
    updateEssayToolAvailability();
    essayToolStatus.textContent = "Could not start voice dictation. Please try again.";
  }
}

function renderAnalysis(result) {
  if (!result || !Array.isArray(result.scores) || result.scores.length !== rubric.length) {
    throw new Error("The AI returned an incomplete review. Please try again.");
  }

  const scoreByName = new Map(result.scores.map(item => [
    typeof item.criterion === "string" ? item.criterion.trim().toLowerCase() : "",
    item
  ]));
  const criterionScores = rubric.map(criterion => {
    const item = scoreByName.get(criterion.name.trim().toLowerCase());
    if (!item || !Number.isInteger(item.score) || item.score < 0 || item.score > 100 ||
        typeof item.feedback !== "string") {
      throw new Error(`The AI returned an invalid score for "${criterion.name}". Please try again.`);
    }
    return item;
  });
  const isEssay = selectedCategory === "Essay";
  if (typeof result.overallFeedback !== "string" ||
      typeof result.colorAssessment !== "string" ||
      !Array.isArray(result.palette) || !Array.isArray(result.improvements) ||
      result.improvements.some(item => typeof item !== "string")) {
    throw new Error("The AI returned an incomplete review. Please try again.");
  }
  if (isEssay &&
      (typeof result.writingFeedback !== "string" || !result.writingFeedback.trim() ||
       !Array.isArray(result.writingCorrections) || result.writingCorrections.length > 6 ||
       result.writingCorrections.some(item =>
         !item || typeof item.original !== "string" || !item.original.trim() ||
         typeof item.suggestion !== "string" || !item.suggestion.trim() ||
         typeof item.explanation !== "string" || !item.explanation.trim()
       ))) {
    throw new Error("The AI returned incomplete essay feedback. Please try again.");
  }

  const totalPoints = rubric.reduce((sum, item) => sum + item.points, 0);
  const earnedPoints = rubric.reduce(
    (sum, item, i) => sum + item.points * criterionScores[i].score / 100, 0
  );
  const overall = Math.round(earnedPoints / totalPoints * 100);

  document.getElementById("emptyResult").hidden = true;
  document.getElementById("scoreContent").hidden = false;
  document.getElementById("statusBadge").textContent = "AI review complete";
  document.getElementById("statusBadge").classList.add("complete");
  document.getElementById("scoreValue").textContent = overall;
  document.getElementById("scoreRing").style.setProperty("--score", `${overall * 3.6}deg`);
  document.getElementById("scoreTitle").textContent =
    overall >= 90 ? "Excellent work" : overall >= 80 ? "Strong output" : "Needs refinement";
  document.getElementById("scoreSummary").textContent = result.overallFeedback;

  const writingReview = document.getElementById("writingReview");
  writingReview.hidden = !isEssay;
  if (isEssay) {
    document.getElementById("writingFeedback").textContent = result.writingFeedback;
    const correctionsList = document.getElementById("writingCorrections");
    correctionsList.replaceChildren();
    if (result.writingCorrections.length === 0) {
      const noCorrections = document.createElement("p");
      noCorrections.className = "no-corrections";
      noCorrections.textContent = "No specific grammar or sentence-organization corrections were identified.";
      correctionsList.append(noCorrections);
    } else {
      result.writingCorrections.forEach(correction => {
        const card = document.createElement("article");
        card.className = "writing-correction";
        [
          ["Original", correction.original],
          ["Suggested revision", correction.suggestion],
          ["Why", correction.explanation]
        ].forEach(([labelText, value]) => {
          const line = document.createElement("p");
          const label = document.createElement("strong");
          label.textContent = `${labelText}:`;
          const text = document.createElement("span");
          text.textContent = value;
          line.append(label, text);
          card.append(line);
        });
        correctionsList.append(card);
      });
    }
    const writingImprovements = document.getElementById("writingImprovements");
    writingImprovements.replaceChildren();
    result.improvements.forEach(improvement => {
      const item = document.createElement("li");
      item.textContent = improvement;
      writingImprovements.append(item);
    });
  }

  const criteriaList = document.getElementById("criteriaList");
  criteriaList.replaceChildren();
  rubric.forEach((criterion, i) => {
    const item = criterionScores[i];
    const row = document.createElement("div");
    row.className = "criterion";
    const label = document.createElement("label");
    label.textContent = criterion.name;
    const track = document.createElement("div");
    track.className = "criterion-track";
    const bar = document.createElement("span");
    bar.style.width = `${item.score}%`;
    track.append(bar);
    const points = document.createElement("strong");
    const earned = criterion.points * item.score / 100;
    points.textContent = `${Number(earned.toFixed(1))}/${criterion.points}`;
    const feedback = document.createElement("p");
    feedback.className = "criterion-feedback";
    feedback.textContent = item.feedback;
    row.append(label, track, points, feedback);
    criteriaList.append(row);
  });

  const visualReview = document.getElementById("visualReview");
  visualReview.hidden = !hasImage || isEssay;
  document.getElementById("colorAssessment").textContent = result.colorAssessment;
  const paletteList = document.getElementById("paletteList");
  paletteList.replaceChildren();
  result.palette.forEach(color => {
    if (!color || !/^#[0-9a-f]{6}$/i.test(color.hex) || typeof color.name !== "string") return;
    const chip = document.createElement("div");
    chip.className = "palette-chip";
    const swatch = document.createElement("span");
    swatch.style.backgroundColor = color.hex;
    swatch.setAttribute("aria-label", color.hex);
    const name = document.createElement("span");
    name.textContent = `${color.name} (${color.hex.toUpperCase()})`;
    chip.append(swatch, name);
    paletteList.append(chip);
  });
  const improvementsList = document.getElementById("improvementsList");
  improvementsList.replaceChildren();
  result.improvements.forEach(improvement => {
    const item = document.createElement("li");
    item.textContent = improvement;
    improvementsList.append(item);
  });
  document.getElementById("suggestionText").textContent =
    result.improvements[0] || result.overallFeedback;
}

checkButton.addEventListener("click", async () => {
  saveTheme(false);
  checkButton.disabled = true;
  checkButton.querySelector("span").textContent = "Analyzing...";
  document.getElementById("statusBadge").textContent = "Analyzing";
  document.getElementById("statusBadge").classList.remove("complete");

  try {
    const image = selectedCategory === "Essay" ? null : await createAnalysisImage();
    const { data: sessionData, error: sessionError } = await authClient.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session) throw new Error("Your sign-in has expired. Sign in again to continue.");
    const response = await fetch(analysisApiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionData.session.access_token}`
      },
      body: JSON.stringify({
        image,
        description: textInput.value.trim(),
        theme: themeInput.value.trim(),
        essayQuestion: selectedCategory === "Essay" ? essayQuestionInput.value.trim() : undefined,
        category: selectedCategory,
        rubric
      })
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(payload && payload.error
        ? payload.error
        : "The AI review service is unavailable. Deploy the site with its Vercel API configured.");
    }
    renderAnalysis(payload);
  } catch (error) {
    document.getElementById("statusBadge").textContent = "Review failed";
    document.getElementById("statusBadge").classList.remove("complete");
    document.getElementById("scoreContent").hidden = true;
    document.getElementById("emptyResult").hidden = false;
    showToast(error.message || "The AI review failed. Please try again.");
  } finally {
    checkButton.querySelector("span").textContent = "AI review my output";
    updateCheckState();
  }
});

document.querySelectorAll(".nav-item").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach(item => item.classList.remove("active"));
    button.classList.add("active");
    if (button.dataset.section !== "checker") {
      showToast(`${button.textContent.trim()} is coming soon`);
    }
  });
});

document.getElementById("themeButton").addEventListener("click", () => {
  document.body.classList.toggle("dark");
});

document.getElementById("editRubricButton").addEventListener("click", openRubricEditor);
document.getElementById("addCriterionButton").addEventListener("click", () => {
  if (rubricRows.children.length >= 8) return;
  addRubricRow();
  updateEditorTotal();
});
rubricRows.addEventListener("input", updateEditorTotal);
rubricRows.addEventListener("click", event => {
  const button = event.target.closest(".remove-criterion-button");
  if (!button || rubricRows.children.length <= 1) return;
  button.closest(".rubric-row").remove();
  updateEditorTotal();
});
rubricForm.addEventListener("submit", event => {
  event.preventDefault();
  const rows = [...rubricRows.querySelectorAll(".rubric-row")];
  const nextRubric = rows.map(row => ({
    name: row.querySelector(".rubric-name").value.trim(),
    points: Number(row.querySelector(".rubric-points").value)
  }));
  if (!validRubric(nextRubric)) {
    rubricError.textContent = "Add 1–8 uniquely named criteria, each with a maximum of 1–100 points.";
    rubricError.hidden = false;
    return;
  }

  try {
    localStorage.setItem(rubricStorageKey(selectedCategory), JSON.stringify(nextRubric));
  } catch (error) {
    rubricError.textContent = "Could not save this rubric in your browser. Check your storage settings and try again.";
    rubricError.hidden = false;
    return;
  }
  rubric = nextRubric;
  updateRubricSummary();
  updateCategoryControls();
  document.getElementById("copyrightYear").textContent = new Date().getFullYear();
  rubricDialog.close();
  document.getElementById("emptyResult").hidden = false;
  document.getElementById("scoreContent").hidden = true;
  document.getElementById("statusBadge").textContent = "Waiting";
  document.getElementById("statusBadge").classList.remove("complete");
  showToast(`${selectedCategory} rubric saved. Check again to apply it.`);
});
document.getElementById("rubricDialogClose").addEventListener("click", () => rubricDialog.close());
document.getElementById("rubricCancelButton").addEventListener("click", () => rubricDialog.close());

const helpDialog = document.getElementById("helpDialog");
document.getElementById("helpButton").addEventListener("click", () => helpDialog.showModal());
document.getElementById("dialogClose").addEventListener("click", () => helpDialog.close());
helpDialog.addEventListener("click", event => {
  if (event.target === helpDialog) helpDialog.close();
});

updateRubricSummary();
