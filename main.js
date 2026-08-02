const video = document.getElementById("video");
const startButton = document.getElementById("startButton");
const stopButton = document.getElementById("stopButton");
const scannerStatus = document.getElementById("scannerStatus");
const cameraOverlay = document.getElementById("cameraOverlay");
const lookupButton = document.getElementById("lookupButton");
const barcodeInput = document.getElementById("barcodeInput");
const resultContainer = document.getElementById("resultContainer");

let stream = null;
let scanInterval = null;
let barcodeDetector = null;
let codeReader = null;
let usingZXing = false;
let lastScanned = "";
const scanCanvas = document.createElement("canvas");
const scanContext = scanCanvas.getContext("2d");
let nestleBrands = new Set();

const externalNestleBrandSource = "https://en.wikipedia.org/w/api.php?action=parse&page=List_of_Nestl%C3%A9_brands&prop=text&format=json&origin=*";
const fallbackNestleBrands = [
  "nescafé",
  "kitkat",
  "nesquik",
  "perrier",
  "nespresso",
  "maggi",
  "buitoni",
  "milo",
  "gerber",
  "purina",
  "s.pellegrino",
  "smarties",
  "toll house",
  "innocent",
  "carnation",
  "stouffer",
  "lean cuisine",
  "hot pockets",
  "chocapic",
  "cailler",
  "sound of the earth"
];

fallbackNestleBrands.forEach((brand) => nestleBrands.add(brand));

const productDatabase = {
  "7613035120141": {
    name: "Nescafé Original",
    brand: "Nescafé",
    ownership: "Nestlé owned",
    diet: "Vegetarian",
    note: "Popular instant coffee brand by Nestlé."
  },
  "4902201106029": {
    name: "KitKat Milk Chocolate",
    brand: "KitKat",
    ownership: "Nestlé owned",
    diet: "Vegetarian",
    note: "Classic chocolate bar from Nestlé."
  },
  "5449000000996": {
    name: "Nesquik Cocoa Powder",
    brand: "Nesquik",
    ownership: "Nestlé owned",
    diet: "Vegetarian",
    note: "Cocoa drink mix brand from Nestlé."
  },
  "7622210449283": {
    name: "Perrier Sparkling Water",
    brand: "Perrier",
    ownership: "Nestlé owned",
    diet: "Vegan",
    note: "Mineral water brand owned by Nestlé."
  },
  "7613036200067": {
    name: "Nespresso Capsules",
    brand: "Nespresso",
    ownership: "Nestlé owned",
    diet: "Vegetarian",
    note: "Coffee capsules and machines from Nestlé."
  },
  "3041239000004": {
    name: "Evian Mineral Water",
    brand: "Evian",
    ownership: "Not Nestlé",
    diet: "Vegan",
    note: "Brand owned by Danone, not Nestlé."
  }
};

async function initBarcodeDetector() {
  if (window.BarcodeDetector) {
    const formats = ["ean_8", "ean_13", "upc_a", "upc_e"];
    try {
      barcodeDetector = new BarcodeDetector({ formats });
      scannerStatus.textContent = "Barcode camera support detected. Tap 'Start Camera' to scan.";
      return;
    } catch (error) {
      console.warn("BarcodeDetector init failed", error);
    }
  }

  if (window.ZXing) {
    scannerStatus.textContent = "Browser does not support BarcodeDetector. A ZXing fallback is available.";
  } else {
    scannerStatus.textContent = "Camera barcode scanning is not supported by this browser. Use manual barcode lookup.";
    cameraOverlay.textContent = "Camera barcode scanning unsupported";
  }
}

function normalizeBrand(brand) {
  return String(brand || "").trim().toLowerCase();
}

function cleanNameForMatching(value) {
  return normalizeBrand(value).replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isNestleBrandMatch(brandValue, entry) {
  const normalizedBrand = cleanNameForMatching(brandValue);
  const normalizedEntry = cleanNameForMatching(entry);
  if (!normalizedBrand || !normalizedEntry || normalizedEntry.length < 4) {
    return false;
  }

  if (normalizedBrand === normalizedEntry) {
    return true;
  }

  const brandTokens = normalizedBrand.split(" ").filter(Boolean);
  const entryTokens = normalizedEntry.split(" ").filter(Boolean);

  if (entryTokens.every((token) => brandTokens.includes(token))) {
    return true;
  }

  const regex = new RegExp(`\\b${escapeRegex(normalizedEntry)}\\b`, "i");
  return regex.test(normalizedBrand);
}

async function loadNestleBrands() {
  try {
    const response = await fetch(externalNestleBrandSource);
    const json = await response.json();
    const html = json.parse?.text?.["*"] || "";
    const parser = new DOMParser();
    const document = parser.parseFromString(html, "text/html");
    const listItems = Array.from(document.querySelectorAll("li"));

    listItems.forEach((li) => {
      const anchorTexts = Array.from(li.querySelectorAll("a"))
        .map((a) => a.textContent.trim().toLowerCase())
        .filter(Boolean);
      anchorTexts.forEach((text) => {
        const cleaned = text.replace(/\s*\([^)]*\)/g, "").replace(/\s*\[.*?\]/g, "").trim();
        if (cleaned && cleaned.length >= 4) {
          nestleBrands.add(cleaned);
        }
      });

      const rawText = li.textContent.trim().toLowerCase();
      const cleaned = rawText.replace(/\s*\([^)]*\)/g, "").replace(/\s*\[.*?\]/g, "").trim();
      if (cleaned) {
        cleaned.split(/[,;•]/).map((segment) => segment.trim()).filter(Boolean).forEach((segment) => {
          if (segment.length >= 4) {
            nestleBrands.add(segment);
          }
        });
      }
    });

    if (nestleBrands.size === 0) {
      throw new Error("No Nestlé brands were parsed from the external source.");
    }
    scannerStatus.textContent = `Loaded ${nestleBrands.size} Nestlé brand names. Ready to scan.`;
  } catch (error) {
    console.warn("Nestlé brand list load failed", error);
    fallbackNestleBrands.forEach((brand) => nestleBrands.add(brand));
    scannerStatus.textContent = "Using fallback Nestlé brand list. Full external loading failed.";
  }
}

function inferOwnership(brand) {
  const normalized = normalizeBrand(brand);
  if (!normalized) {
    return "Unknown - not verified";
  }
  if (normalized.includes("nestle") || normalized.includes("nestlé")) {
    return "Nestlé owned";
  }
  for (const entry of nestleBrands) {
    if (isNestleBrandMatch(normalized, entry)) {
      return "Nestlé affiliated";
    }
  }
  return "Not Nestlé or unknown";
}

function inferDiet(product) {
  const labels = [
    ...(product.labels_tags || []),
    ...(product.labels || [])
  ].map((tag) => String(tag).toLowerCase());

  const textToCheck = [
    product.product_name,
    product.generic_name,
    product.brands,
    product.ingredients_text,
    product.allergens
  ].filter(Boolean).join(" ").toLowerCase();

  const hasLabel = (terms) => terms.some((term) => labels.some((label) => label === term || label.includes(term)));
  const hasNonVegetarian = /meat|fish|poultry|bacon|ham|gelatin|gelatine|seafood|shellfish/.test(textToCheck);
  const hasDairy = /milk|butter|cheese|cream|yogurt|yoghurt|whey|casein|lactose/.test(textToCheck);

  if (hasLabel(["en:vegan", "vegan"]) && !hasDairy && !hasNonVegetarian) {
    return "Vegan";
  }
  if (hasLabel(["en:vegetarian", "vegetarian"]) && !hasNonVegetarian) {
    return "Vegetarian";
  }
  return "Unknown";
}

function showResult(product, code, source = "Local dataset") {
  const ownershipText = product.ownership || "Not Nestlé or unknown";
  const ownershipBadge = ownershipText.includes("Nestlé owned") ? "NESTLÉ PRODUCT" : ownershipText.includes("Nestlé affiliated") ? "NESTLÉ AFFILIATED" : "NOT NESTLÉ";
  const badgeClass = ownershipBadge === "NOT NESTLÉ" ? "negative" : ownershipBadge === "NESTLÉ AFFILIATED" ? "affiliated" : "positive";
  const dietRow = product.diet && product.diet !== "Unknown" ? `
    <div class="result-row">
      <span class="result-label">Diet</span>
      <span class="result-value">${product.diet}</span>
    </div>
  ` : `
    <div class="result-row">
      <span class="result-label">Diet</span>
      <span class="result-value">Not confirmed</span>
    </div>
  `;
  const subtext = ownershipBadge === "NOT NESTLÉ"
    ? "This product is not detected as Nestlé-owned or Nestlé-affiliated."
    : ownershipBadge === "NESTLÉ AFFILIATED"
      ? "This product is likely affiliated with Nestlé based on brand matching."
      : "This product is recognized as a Nestlé product.";

  resultContainer.classList.remove("empty");
  resultContainer.innerHTML = `
    <div class="result-badge ${badgeClass}">${ownershipBadge}</div>
    <div class="result-subtext">${subtext}</div>
    <div class="result-row">
      <span class="result-label">Barcode</span>
      <span class="result-value">${code}</span>
    </div>
    <div class="result-row">
      <span class="result-label">Product</span>
      <span class="result-value">${product.name}</span>
    </div>
    <div class="result-row">
      <span class="result-label">Brand</span>
      <span class="result-value">${product.brand}</span>
    </div>
    <div class="result-row">
      <span class="result-label">Ownership</span>
      <span class="result-value">${ownershipText}</span>
    </div>
    ${dietRow}
    <div class="result-row">
      <span class="result-label">Source</span>
      <span class="result-value">${source}</span>
    </div>
    <p class="status">${product.note}</p>
  `;
}

function showUnknown(code) {
  resultContainer.classList.remove("empty");
  resultContainer.innerHTML = `
    <div class="result-row">
      <span class="result-label">Barcode</span>
      <span class="result-value">${code}</span>
    </div>
    <p class="status">No matching product was found in the current dataset or Open Food Facts. Try another barcode, or add more entries to <code>main.js</code>.</p>
  `;
}

function lookupProduct(code) {
  const normalized = String(code).replace(/\D/g, "");
  if (!normalized) {
    scannerStatus.textContent = "Enter a valid numeric barcode to search.";
    return;
  }

  const product = productDatabase[normalized];
  if (product) {
    showResult(product, normalized, "Local dataset");
    return;
  }

  scannerStatus.textContent = "Looking up barcode in Open Food Facts...";
  fetchProductFromOpenFoodFacts(normalized)
    .then((externalProduct) => {
      if (externalProduct) {
        showResult(externalProduct, normalized, "Open Food Facts");
      } else {
        showUnknown(normalized);
      }
    })
    .catch((error) => {
      console.error(error);
      showUnknown(normalized);
      scannerStatus.textContent = "Lookup failed. Please try again or use manual search.";
    });
}

async function fetchProductFromOpenFoodFacts(code) {
  const url = `https://world.openfoodfacts.org/api/v0/product/${code}.json`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Open Food Facts request failed: ${response.status}`);
  }
  const data = await response.json();
  if (data.status !== 1) {
    return null;
  }

  const product = data.product || {};
  const brand = product.brands || product.brands_tags?.join(", ") || "Unknown brand";
  return {
    name: product.product_name || product.generic_name || "Unknown product",
    brand,
    ownership: inferOwnership(brand),
    diet: inferDiet(product),
    note: product.generic_name || product.ingredients_text || "Product data retrieved from Open Food Facts."
  };
}

async function detectBarcodeFrame() {
  if (!barcodeDetector || video.readyState < HTMLMediaElement.HAVE_ENOUGH_DATA) {
    return [];
  }
  try {
    const direct = await barcodeDetector.detect(video);
    if (direct.length > 0) {
      return direct;
    }
    if (!scanContext || video.videoWidth === 0 || video.videoHeight === 0) {
      return [];
    }
    scanCanvas.width = video.videoWidth;
    scanCanvas.height = video.videoHeight;
    scanContext.drawImage(video, 0, 0, scanCanvas.width, scanCanvas.height);
    const rotations = [90, 180, 270];
    for (const deg of rotations) {
      const rotatedCanvas = document.createElement("canvas");
      rotatedCanvas.width = deg % 180 === 0 ? scanCanvas.width : scanCanvas.height;
      rotatedCanvas.height = deg % 180 === 0 ? scanCanvas.height : scanCanvas.width;
      const rotatedContext = rotatedCanvas.getContext("2d");
      rotatedContext.save();
      rotatedContext.translate(rotatedCanvas.width / 2, rotatedCanvas.height / 2);
      rotatedContext.rotate((deg * Math.PI) / 180);
      rotatedContext.drawImage(scanCanvas, -scanCanvas.width / 2, -scanCanvas.height / 2);
      rotatedContext.restore();
      const rotatedResults = await barcodeDetector.detect(rotatedCanvas);
      if (rotatedResults.length > 0) {
        return rotatedResults;
      }
    }
  } catch (error) {
    console.warn("Scan failed", error);
  }
  return [];
}

async function scanFrame() {
  if (!barcodeDetector || video.readyState < HTMLMediaElement.HAVE_ENOUGH_DATA) {
    return;
  }

  try {
    const results = await detectBarcodeFrame();
    if (results.length > 0) {
      const barcode = results[0].rawValue || results[0].displayValue;
      if (barcode && barcode !== lastScanned) {
        lastScanned = barcode;
        lookupProduct(barcode);
        scannerStatus.textContent = `Scanned barcode: ${barcode}`;
        const frame = document.querySelector(".video-frame");
        frame.classList.add("scan-success");
        cameraOverlay.classList.add("success");
        cameraOverlay.textContent = "Product captured!";
        setTimeout(() => {
          frame.classList.remove("scan-success");
          cameraOverlay.classList.remove("success");
          cameraOverlay.textContent = "Scanning for barcode...";
        }, 900);
      }
    }
  } catch (error) {
    console.warn("Scan failed", error);
  }
}

function startZXingScanner() {
  if (!window.ZXing) {
    scannerStatus.textContent = "ZXing scanner fallback is unavailable.";
    return;
  }
  usingZXing = true;
  codeReader = codeReader || new ZXing.BrowserMultiFormatReader();
  cameraOverlay.style.opacity = "0";
  startButton.disabled = true;
  stopButton.disabled = false;
  scannerStatus.textContent = "Camera active. Hold the barcode inside the frame to scan.";

  codeReader.decodeFromVideoDevice(undefined, video, (result, err) => {
    if (result && result.text) {
      const barcode = result.text;
      if (barcode !== lastScanned) {
        lastScanned = barcode;
        lookupProduct(barcode);
        scannerStatus.textContent = `Scanned barcode: ${barcode}`;
      }
    }
    if (err && !(err instanceof ZXing.NotFoundException)) {
      console.warn("ZXing decode error", err);
    }
  }).catch((error) => {
    console.error("ZXing start failed", error);
    scannerStatus.textContent = "Camera scanning failed. Use manual barcode lookup.";
    usingZXing = false;
  });
}

async function startCamera() {
  if (stream || usingZXing) {
    return;
  }

  if (barcodeDetector) {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      video.srcObject = stream;
      const frame = document.querySelector(".video-frame");
      frame.classList.add("active");
      cameraOverlay.classList.add("active");
      cameraOverlay.textContent = "Scanning for barcode...";
      startButton.disabled = true;
      stopButton.disabled = false;
      scannerStatus.textContent = "Camera active. Hold the barcode inside the frame to scan.";
      scanInterval = setInterval(scanFrame, 300);
    } catch (error) {
      console.error(error);
      scannerStatus.textContent = "Unable to access camera. Please allow camera permissions or use manual lookup.";
    }
  } else if (window.ZXing) {
    startZXingScanner();
  } else {
    scannerStatus.textContent = "This device does not support camera capture. Use manual barcode lookup.";
  }
}

function stopCamera() {
  if (scanInterval) {
    clearInterval(scanInterval);
    scanInterval = null;
  }
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }
  if (usingZXing && codeReader) {
    codeReader.reset();
    usingZXing = false;
  }
  video.srcObject = null;
  document.querySelector(".video-frame").classList.remove("active");
  cameraOverlay.classList.remove("active", "success", "error");
  cameraOverlay.style.opacity = "1";
  cameraOverlay.textContent = "Camera not active";
  startButton.disabled = false;
  stopButton.disabled = true;
  scannerStatus.textContent = "Camera stopped. Use manual lookup or restart the camera.";
}

startButton.addEventListener("click", () => {
  if (window.navigator.mediaDevices && window.navigator.mediaDevices.getUserMedia) {
    startCamera();
  } else {
    scannerStatus.textContent = "This device does not support camera capture. Use manual barcode lookup.";
  }
});

stopButton.addEventListener("click", stopCamera);
lookupButton.addEventListener("click", () => lookupProduct(barcodeInput.value));
barcodeInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    lookupProduct(barcodeInput.value);
  }
});

window.addEventListener("load", () => {
  initBarcodeDetector();
  loadNestleBrands();
});
