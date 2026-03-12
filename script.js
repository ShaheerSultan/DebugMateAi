
const ANTHROPIC_API_KEY = "YOUR_ANTHROPIC_KEY_HERE";

const OPENROUTER_API_KEY = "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";

const LOADER_STEPS = [
  "Reading error context…",
  "Identifying root cause…",
  "Generating fix…",
  "Formatting response…",
];

// ─── DOM Refs ─────────────────────────────────────────────────
const navbar        = document.getElementById("navbar");
const hamburger     = document.getElementById("hamburger");
const navLinks      = document.getElementById("nav-links");
const codeInput     = document.getElementById("code-input");
const errorInput    = document.getElementById("error-input");
const languageSel   = document.getElementById("language");
const analyzeBtn    = document.getElementById("analyze-btn");
const btnLabel      = document.getElementById("btn-label");
const btnIcon       = document.getElementById("btn-icon");
const loader        = document.getElementById("loader");
const loaderStep    = document.getElementById("loader-step");
const validationMsg = document.getElementById("validation-msg");
const resultSec     = document.getElementById("result-section");
const explanationEl = document.getElementById("explanation-text");
const solutionEl    = document.getElementById("solution-text");
const fixedCodeEl   = document.getElementById("fixed-code");
const copyBtn       = document.getElementById("copy-btn");
const copyLabel     = document.getElementById("copy-label");
const resetBtn      = document.getElementById("reset-btn");
const lineNumbers   = document.getElementById("line-numbers");

// ─── Navbar ───────────────────────────────────────────────────
window.addEventListener("scroll", () => {
  navbar.classList.toggle("scrolled", window.scrollY > 20);
});
hamburger.addEventListener("click", () => {
  hamburger.classList.toggle("open");
  navLinks.classList.toggle("open");
});
navLinks.querySelectorAll("a").forEach(a => {
  a.addEventListener("click", () => {
    hamburger.classList.remove("open");
    navLinks.classList.remove("open");
  });
});

// ─── Line numbers ─────────────────────────────────────────────
function updateLineNumbers() {
  const lines = codeInput.value.split("\n").length;
  lineNumbers.innerHTML = Array.from({ length: lines }, (_, i) => i + 1).join("<br>");
}
codeInput.addEventListener("input", updateLineNumbers);
codeInput.addEventListener("scroll", () => { lineNumbers.scrollTop = codeInput.scrollTop; });
updateLineNumbers();

// ─── Validation ───────────────────────────────────────────────
function validate() {
  if (!codeInput.value.trim()) { showValidation("⚠ Please paste your code before analyzing."); return false; }
  if (!errorInput.value.trim()) { showValidation("⚠ Please add the error message from your console."); return false; }
  clearValidation();
  return true;
}
function showValidation(msg) {
  validationMsg.textContent = msg;
  codeInput.classList.toggle("err", !codeInput.value.trim());
  errorInput.classList.toggle("err", !errorInput.value.trim());
}
function clearValidation() {
  validationMsg.textContent = "";
  codeInput.classList.remove("err");
  errorInput.classList.remove("err");
}

// ─── Loader ───────────────────────────────────────────────────
let loaderInterval = null;
function startLoader() {
  loader.hidden = false;
  let i = 0;
  loaderStep.textContent = LOADER_STEPS[0];
  loaderInterval = setInterval(() => { i = (i + 1) % LOADER_STEPS.length; loaderStep.textContent = LOADER_STEPS[i]; }, 1400);
}
function stopLoader() { clearInterval(loaderInterval); loader.hidden = true; }
function setBtnLoading() { analyzeBtn.disabled = true; btnLabel.textContent = "Analyzing…"; btnIcon.textContent = ""; }
function resetBtnState() { analyzeBtn.disabled = false; btnLabel.textContent = "Analyze Error"; btnIcon.textContent = "⚡"; }

// API call 
async function callAnthropicAPI(language, code, error) {
  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5",
      max_tokens: 1500,
      system: "You are DebugMate AI. You ONLY respond with valid JSON objects. No markdown, no backticks, no text outside JSON.",
      messages: [{
        role: "user",
        content: `Debug this ${language} error and respond with ONLY this JSON:\n{"explanation":"2-3 sentences about root cause","solution":"1. step 2. step 3. step","fixedCode":"corrected code"}\n\nCODE:\n${code}\n\nERROR:\n${error}`
      }],
    }),
  });
  if (!resp.ok) { const e = await resp.json().catch(() => ({})); throw new Error(e?.error?.message || "Anthropic HTTP " + resp.status); }
  const data = await resp.json();
  return data?.content?.[0]?.text || "";
}

// OpenRouter API call 
async function callOpenRouterAPI(language, code, error) {
  const models = [
    "stepfun/step-3.5-flash:free",
    "google/gemma-2-9b-it:free",
    "mistralai/mistral-7b-instruct:free",
    "qwen/qwen-2-7b-instruct:free",
  ];
  const prompt = `Debug this ${language} code. Respond with ONLY a JSON object (no markdown, no extra text):\n{"explanation":"root cause","solution":"1. step 2. step","fixedCode":"fixed code"}\n\nCODE: ${code}\nERROR: ${error}`;
  
  for (const model of models) {
    try {
      const resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${OPENROUTER_API_KEY}`,
          "HTTP-Referer": window.location.href,
          "X-Title": "DebugMate AI",
        },
        body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], max_tokens: 1500, temperature: 0.1 }),
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      const text = data?.choices?.[0]?.message?.content || "";
      console.log(`[${model}] Raw response:`, text);
      if (text.trim()) return text;
    } catch (e) { console.warn(`Model ${model} failed:`, e.message); }
  }
  throw new Error("All models failed. Check your OpenRouter API key.");
}

// ─── Robust JSON parser — 6 fallback strategies 
function parseAIResponse(raw) {
  console.log("Parsing raw AI response:", raw);
  let text = raw.trim();

  // 1. Strip markdown fences
  text = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();

  // 2. Extract first { ... last }
  const s = text.indexOf("{"), e = text.lastIndexOf("}");
  if (s !== -1 && e > s) text = text.slice(s, e + 1);

  // 3. Direct parse
  try { const r = JSON.parse(text); if (r && (r.explanation || r.fixedCode)) return r; } catch (_) {}

  // 4. Fix unescaped newlines character-by-character
  try {
    let fixed = "", inStr = false, esc = false;
    for (const ch of text) {
      if (esc) { fixed += ch; esc = false; continue; }
      if (ch === "\\") { esc = true; fixed += ch; continue; }
      if (ch === '"') { inStr = !inStr; fixed += ch; continue; }
      if (inStr && ch === "\n") { fixed += "\\n"; continue; }
      if (inStr && ch === "\r") continue;
      fixed += ch;
    }
    const r = JSON.parse(fixed);
    if (r && (r.explanation || r.fixedCode)) return r;
  } catch (_) {}

  // 5. Regex field extraction
  const grab = (key) => {
    const m = text.match(new RegExp('"' + key + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"', "s"));
    return m ? m[1].replace(/\\n/g, "\n").replace(/\\t/g, "\t") : null;
  };
  const explanation = grab("explanation");
  const solution    = grab("solution");
  const fixedCode   = grab("fixedCode");
  if (explanation || fixedCode) return { explanation: explanation || "", solution: solution || "", fixedCode: fixedCode || "" };

  // 6. Return raw as-is so user sees something
  return {
    explanation: "AI returned an unstructured response.",
    solution: "Check browser console (F12) for the raw response and try again.",
    fixedCode: raw,
  };
}

// ─── Render ───────────────────────────────────────────────────
function renderResult(data) {
  explanationEl.innerHTML = formatText(data.explanation || "No explanation provided.");
  solutionEl.innerHTML    = formatText(data.solution    || "No solution provided.");
  fixedCodeEl.textContent = (data.fixedCode || "// No fixed code returned.").trim();
  resultSec.hidden = false;
  setTimeout(() => resultSec.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
}
function formatText(t) {
  return t.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>").replace(/^(\d+\.\s)/gm, "<br><strong>$1</strong>").replace(/\n/g, "<br>");
}

// ─── Main handler ─────────────────────────────────────────────
analyzeBtn.addEventListener("click", async () => {
  if (!validate()) return;
  const language = languageSel.value;
  const code     = codeInput.value.trim();
  const error    = errorInput.value.trim();

  setBtnLoading(); startLoader(); resultSec.hidden = true; clearValidation();

  try {
    let rawText = "";
    const hasAnthropic   = ANTHROPIC_API_KEY   && !ANTHROPIC_API_KEY.includes("YOUR_");
    const hasOpenRouter  = OPENROUTER_API_KEY  && !OPENROUTER_API_KEY.includes("YOUR_");

    if (hasAnthropic) {
      try { rawText = await callAnthropicAPI(language, code, error); }
      catch (e) { console.warn("Anthropic failed:", e.message); }
    }
    if (!rawText && hasOpenRouter) {
      rawText = await callOpenRouterAPI(language, code, error);
    }
    if (!rawText) {
      // No key set — show demo
      renderResult(getDemoResult(language));
      validationMsg.textContent = "⚠ No API key set — showing demo result. Add your key to script.js line 9 or 12.";
      return;
    }

    renderResult(parseAIResponse(rawText));
  } catch (err) {
    console.error("DebugMate error:", err);
    validationMsg.textContent = `⚠ ${err.message}`;
    renderResult(getDemoResult(language));
  } finally {
    stopLoader(); resetBtnState();
  }
});

// ─── Demo fallback ────────────────────────────────────────────
function getDemoResult(language) {
  const d = {
    javascript: {
      explanation: "**TypeError: Cannot read properties of undefined** occurs because you're accessing a property on an `undefined` value. This usually happens when async data hasn't loaded yet or an object wasn't initialized.",
      solution: "1. Use **optional chaining** (`?.`) to safely access nested properties.\n2. Add a null/undefined check before accessing the value.\n3. If async, make sure you `await` the data fetch before using the result.",
      fixedCode: "// Before (broken)\nconst name = user.profile.name;\n\n// After (fixed)\nconst name = user?.profile?.name ?? 'Anonymous';",
    },
    python: {
      explanation: "**AttributeError** or **TypeError** means you're calling a method on `None` or wrong type. Python is strict about types and won't auto-convert them.",
      solution: "1. Check for `None` before accessing attributes.\n2. Use `getattr(obj, 'attr', default)` for safe access.\n3. Verify function return types.",
      fixedCode: "# Before (broken)\nresult = fetch_data()\nprint(result.value)\n\n# After (fixed)\nresult = fetch_data()\nif result is not None:\n    print(result.value)",
    },
    cpp: {
      explanation: "**Segmentation fault** means your program accessed memory it doesn't own — typically a null or uninitialized pointer dereference.",
      solution: "1. Always initialize pointers to `nullptr`.\n2. Check for `nullptr` before dereferencing.\n3. Prefer smart pointers (`std::unique_ptr`).",
      fixedCode: "// Before (broken)\nint* ptr;\nstd::cout << *ptr;\n\n// After (fixed)\nint* ptr = nullptr;\nif (ptr != nullptr) {\n    std::cout << *ptr;\n}",
    },
    java: {
      explanation: "**NullPointerException** is thrown when you call a method or access a field on a `null` reference. It's the most common runtime exception in Java.",
      solution: "1. Check for `null` before calling methods.\n2. Use `Optional<T>` for values that may be absent.\n3. Initialize all objects before use.",
      fixedCode: "// Before (broken)\nSystem.out.println(user.getName().toUpperCase());\n\n// After (fixed)\nif (user != null && user.getName() != null) {\n    System.out.println(user.getName().toUpperCase());\n}",
    },
  };
  return d[language] || d.javascript;
}

// ─── Copy ─────────────────────────────────────────────────────
copyBtn.addEventListener("click", async () => {
  const code = fixedCodeEl.textContent;
  try {
    await navigator.clipboard.writeText(code);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = code; document.body.appendChild(ta); ta.select();
    document.execCommand("copy"); document.body.removeChild(ta);
  }
  copyBtn.classList.add("copied"); copyLabel.textContent = "Copied!";
  setTimeout(() => { copyBtn.classList.remove("copied"); copyLabel.textContent = "Copy Code"; }, 2000);
});

// ─── Reset ────────────────────────────────────────────────────
resetBtn.addEventListener("click", () => {
  resultSec.hidden = true; codeInput.value = ""; errorInput.value = "";
  clearValidation(); updateLineNumbers();
  document.getElementById("debugger").scrollIntoView({ behavior: "smooth" });
});

// ─── Smooth scroll ────────────────────────────────────────────
document.querySelectorAll('a[href^="#"]').forEach(a => {
  a.addEventListener("click", e => {
    const t = document.querySelector(a.getAttribute("href"));
    if (t) { e.preventDefault(); t.scrollIntoView({ behavior: "smooth", block: "start" }); }
  });
});