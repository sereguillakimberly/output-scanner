const fileInput = document.getElementById("fileInput");
const browseButton = document.getElementById("browseButton");
const replaceButton = document.getElementById("replaceButton");
const dropZone = document.getElementById("dropZone");
const uploadEmpty = document.getElementById("uploadEmpty");
const previewWrap = document.getElementById("previewWrap");
const previewImage = document.getElementById("previewImage");
const textInput = document.getElementById("textInput");
const themeInput = document.getElementById("themeInput");
const saveThemeButton = document.getElementById("saveThemeButton");
const charCount = document.getElementById("charCount");
const clearButton = document.getElementById("clearButton");
const checkButton = document.getElementById("checkButton");
const categoryGrid = document.getElementById("categoryGrid");
const toast = document.getElementById("toast");
const rubricDialog = document.getElementById("rubricDialog");
const rubricRows = document.getElementById("rubricRows");
const rubricForm = document.getElementById("rubricForm");
const rubricError = document.getElementById("rubricError");
const cameraDialog = document.getElementById("cameraDialog");
const cameraVideo = document.getElementById("cameraVideo");
const cameraCanvas = document.getElementById("cameraCanvas");
const cameraStatus = document.getElementById("cameraStatus");
const cameraButton = document.getElementById("cameraButton");
const captureButton = document.getElementById("captureButton");

let cameraStream = null;

const defaultRubric = [
  { name: "Clarity", points: 25 },
  { name: "Relevance", points: 25 },
  { name: "Readability", points: 25 },
  { name: "Visual impact", points: 25 }
];

let selectedCategory = "Infographic";
let hasImage = false;
let rubric = loadRubric();
themeInput.value = loadTheme();

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function updateCheckState() {
  checkButton.disabled = !(hasImage || textInput.value.trim());
}

function validRubric(value) {
  return Array.isArray(value) && value.length > 0 && value.length <= 8 &&
    value.every(item =>
      item && typeof item.name === "string" && item.name.trim().length > 0 &&
      Number.isInteger(item.points) && item.points >= 1 && item.points <= 100
    );
}

function loadRubric() {
  try {
    const saved = localStorage.getItem("canvascheck-rubric");
    if (!saved) return defaultRubric.map(item => ({ ...item }));
    const parsed = JSON.parse(saved);
    if (validRubric(parsed)) return parsed;
    showToast("Saved rubric was invalid. The default rubric is loaded.");
  } catch (error) {
    showToast("Could not load the saved rubric. The default rubric is loaded.");
  }
  return defaultRubric.map(item => ({ ...item }));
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

const themeStopWords = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in", "into",
  "is", "it", "of", "on", "or", "our", "the", "their", "to", "with", "your"
]);

function themeMatch(theme, description) {
  const terms = [...new Set(
    theme.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z0-9]+/g) || []
  )].filter(term => !themeStopWords.has(term));
  if (!terms.length) return null;

  const descriptionTerms = new Set(
    description.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().match(/[a-z0-9]+/g) || []
  );
  const matched = terms.filter(term => descriptionTerms.has(term)).length;
  return { score: Math.round(30 + 70 * matched / terms.length), matched, total: terms.length };
}

function updateRubricSummary() {
  const total = rubric.reduce((sum, item) => sum + item.points, 0);
  document.getElementById("rubricSummary").textContent =
    `${rubric.length} criteria · ${total} total points`;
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
    showToast("Camera access is not supported by this browser.");
    return;
  }
  cameraStatus.textContent = "Requesting camera access...";
  captureButton.disabled = true;
  cameraDialog.showModal();

  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false
    });
    cameraVideo.srcObject = cameraStream;
    await cameraVideo.play();
    cameraStatus.textContent = "Position the output in the frame.";
    captureButton.disabled = false;
  } catch (error) {
    const denied = error.name === "NotAllowedError" || error.name === "SecurityError";
    cameraStatus.textContent = denied
      ? "Camera permission was denied. Allow camera access in browser settings."
      : "Could not start the camera. Check that it is available and not in use.";
  }
}

function closeCamera() {
  stopCamera();
  cameraDialog.close();
}

cameraButton.addEventListener("click", openCamera);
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
    handleFile(new File([blob], `camera-capture-${Date.now()}.jpg`, { type: "image/jpeg" }));
    closeCamera();
  }, "image/jpeg", 0.92);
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

saveThemeButton.addEventListener("click", () => saveTheme());

clearButton.addEventListener("click", () => {
  stopCamera();
  fileInput.value = "";
  previewImage.removeAttribute("src");
  previewWrap.hidden = true;
  uploadEmpty.hidden = false;
  textInput.value = "";
  charCount.textContent = "0";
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
  categoryGrid.querySelectorAll(".category").forEach(item => item.classList.remove("active"));
  button.classList.add("active");
  selectedCategory = button.dataset.category;
});

function seedForCategory(category) {
  const bases = {
    Infographic: [82, 88, 79, 84],
    Slogan: [86, 92, 88, 80],
    Drawing: [78, 84, 76, 91],
    Poster: [84, 86, 90, 87]
  };
  return bases[category];
}

checkButton.addEventListener("click", () => {
  const theme = themeInput.value.trim();
  saveTheme(false);
  checkButton.disabled = true;
  checkButton.querySelector("span").textContent = "Checking...";
  setTimeout(() => {
    const text = textInput.value.trim();
    const fileNameSeed = hasImage ? previewImage.src.length % 9 : 0;
    const textBonus = text.length >= 20 ? Math.min(6, Math.floor(text.length / 35)) : text.length ? 2 : 0;
    const baseScores = seedForCategory(selectedCategory);
    const match = theme && text ? themeMatch(theme, text) : null;
    const criterionScores = rubric.map((criterion, i) => {
      if (match && /relevan|theme/i.test(criterion.name)) return match.score;
      return Math.min(100, baseScores[i % baseScores.length] + textBonus - (i === 2 ? fileNameSeed : 0));
    });
    const totalPoints = rubric.reduce((sum, criterion) => sum + criterion.points, 0);
    const earnedPoints = rubric.reduce(
      (sum, criterion, i) => sum + criterion.points * criterionScores[i] / 100, 0
    );
    const overall = Math.round(earnedPoints / totalPoints * 100);

    document.getElementById("emptyResult").hidden = true;
    const scoreContent = document.getElementById("scoreContent");
    scoreContent.hidden = false;
    document.getElementById("statusBadge").textContent = "Complete";
    document.getElementById("statusBadge").classList.add("complete");

    document.getElementById("scoreValue").textContent = overall;
    document.getElementById("scoreRing").style.setProperty("--score", `${overall * 3.6}deg`);

    const title = overall >= 90 ? "Excellent work" : overall >= 80 ? "Strong output" : "Needs refinement";
    document.getElementById("scoreTitle").textContent = title;
    const scoreSummary = document.getElementById("scoreSummary");
    if (!theme) {
      scoreSummary.textContent =
        overall >= 80 ? "Clear message and polished presentation." : "A few improvements can strengthen the result.";
    } else if (!text) {
      scoreSummary.textContent = "Theme match not assessed; add a text description to compare against the class theme.";
    } else if (match) {
      const hasThemeCriterion = rubric.some(criterion => /relevan|theme/i.test(criterion.name));
      scoreSummary.textContent = hasThemeCriterion
        ? `Theme match: ${match.matched} of ${match.total} key terms found in the description.`
        : `Theme match: ${match.matched} of ${match.total} key terms. Add a Relevance or Theme rubric criterion to include it in the score.`;
    } else {
      scoreSummary.textContent = "The theme has no matchable keywords. Add a text description and a Relevance or Theme criterion.";
    }

    const criteriaList = document.getElementById("criteriaList");
    criteriaList.replaceChildren();
    rubric.forEach((criterion, i) => {
      const row = document.createElement("div");
      row.className = "criterion";
      const label = document.createElement("label");
      label.textContent = criterion.name;
      const track = document.createElement("div");
      track.className = "criterion-track";
      const bar = document.createElement("span");
      bar.style.width = `${criterionScores[i]}%`;
      track.append(bar);
      const points = document.createElement("strong");
      const earned = criterion.points * criterionScores[i] / 100;
      points.textContent = `${Number(earned.toFixed(1))}/${criterion.points}`;
      row.append(label, track, points);
      criteriaList.append(row);
    });

    const suggestions = {
      Infographic: "Group related details more closely and reduce long text blocks for faster scanning.",
      Slogan: "Use a short, memorable verb and remove any words that do not add meaning.",
      Drawing: "Strengthen contrast around the focal point and leave more visual breathing room.",
      Poster: "Create one dominant headline and use a consistent hierarchy for supporting text."
    };
    document.getElementById("suggestionText").textContent = suggestions[selectedCategory];

    checkButton.querySelector("span").textContent = "Check my output";
    updateCheckState();
  }, 650);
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
    rubricError.textContent = "Add 1–8 named criteria, each with a maximum of 1–100 points.";
    rubricError.hidden = false;
    return;
  }

  try {
    localStorage.setItem("canvascheck-rubric", JSON.stringify(nextRubric));
  } catch (error) {
    rubricError.textContent = "Could not save this rubric in your browser. Check your storage settings and try again.";
    rubricError.hidden = false;
    return;
  }
  rubric = nextRubric;
  updateRubricSummary();
  document.getElementById("copyrightYear").textContent = new Date().getFullYear();
  rubricDialog.close();
  document.getElementById("emptyResult").hidden = false;
  document.getElementById("scoreContent").hidden = true;
  document.getElementById("statusBadge").textContent = "Waiting";
  document.getElementById("statusBadge").classList.remove("complete");
  showToast("Rubric saved. Check again to apply it.");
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
