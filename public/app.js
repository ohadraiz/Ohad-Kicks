// פנדל הזהב – ממשק ומעבר בין מסכים.
// שלב 2 (שלד): ניווט, בדיקת כינוי ודיאלוג יציאה.
// מכניקת המשחק תתווסף בשלב 3, ו-Firebase בשלב 4.

const NICK_MIN = 2;
const NICK_MAX = 16;
const NICK_STORAGE_KEY = "golden-penalty:nickname";

const screens = new Map(
  [...document.querySelectorAll("[data-screen]")].map((el) => [el.dataset.screen, el])
);

const announcer = document.getElementById("announcer");

const SCREEN_NAMES = {
  home: "מסך פתיחה",
  nickname: "בחירת כינוי",
  game: "משחק",
  summary: "סיכום הסבב",
  leaderboard: "לוח המובילים",
};

let current = "home";

/** מכריז הודעה למקריאי מסך. */
function announce(text) {
  announcer.textContent = "";
  // השהיה קצרה כדי שאותה הודעה תוכרז שוב
  requestAnimationFrame(() => { announcer.textContent = text; });
}

/** מציג מסך אחד ומעביר את המיקוד לכותרת שלו. */
function showScreen(name, { initial = false } = {}) {
  const next = screens.get(name);
  if (!next) return;
  for (const [key, el] of screens) el.hidden = key !== name;
  current = name;

  if (!initial) {
    const heading = next.querySelector("[tabindex='-1']");
    if (heading) heading.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    announce(SCREEN_NAMES[name] ?? "");
  }

  if (name === "nickname") prefillNickname();
  if (name === "summary") fillSummary();
}

// כל כפתור עם data-go מעביר למסך המתאים
document.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-go]");
  if (!btn) return;
  showScreen(btn.dataset.go);
});

// ---------- כינוי ----------
const nickForm = document.getElementById("nickname-form");
const nickInput = document.getElementById("nickname-input");
const nickError = document.getElementById("nickname-error");

/** בודק כינוי ומחזיר הודעת שגיאה, או null אם הוא תקין. */
function validateNickname(raw) {
  const value = raw.trim();
  if (value.length === 0) return "צריך להקליד כינוי.";
  if (value.length < NICK_MIN) return `הכינוי קצר מדי. צריך לפחות ${NICK_MIN} תווים.`;
  if (value.length > NICK_MAX) return `הכינוי ארוך מדי. מותר עד ${NICK_MAX} תווים.`;
  return null;
}

function showNickError(message) {
  nickError.textContent = message;
  nickError.hidden = false;
  nickInput.setAttribute("aria-invalid", "true");
}

function clearNickError() {
  nickError.hidden = true;
  nickError.textContent = "";
  nickInput.removeAttribute("aria-invalid");
}

function prefillNickname() {
  if (nickInput.value) return;
  try {
    nickInput.value = localStorage.getItem(NICK_STORAGE_KEY) ?? "";
  } catch {
    // localStorage חסום: ממשיכים בלי מילוי מוקדם
  }
}

nickInput.addEventListener("input", clearNickError);

nickForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const error = validateNickname(nickInput.value);
  if (error) {
    showNickError(error);
    nickInput.focus();
    return;
  }
  const nickname = nickInput.value.trim();
  nickInput.value = nickname;
  try {
    localStorage.setItem(NICK_STORAGE_KEY, nickname);
  } catch {
    // לא קריטי
  }
  // שלב 4: כאן תיתפס הבעלות על הכינוי ב-Firebase
  showScreen("game");
});

// ---------- יציאה באמצע סבב ----------
const exitDialog = document.getElementById("exit-dialog");

document.getElementById("exit-round").addEventListener("click", () => {
  exitDialog.showModal();
});
document.getElementById("exit-cancel").addEventListener("click", () => {
  exitDialog.close();
});
document.getElementById("exit-confirm").addEventListener("click", () => {
  exitDialog.close();
  showScreen("home");
});

// ---------- סיכום ----------
function fillSummary() {
  document.getElementById("sum-nickname").textContent = nickInput.value.trim() || "—";
  document.getElementById("save-status").textContent = "";
}

document.getElementById("save-score").addEventListener("click", () => {
  // שלב 4: שמירה אמיתית ב-Firestore. עד אז לא מציגים "נשמר".
  document.getElementById("save-status").textContent =
    "השמירה עדיין לא מחוברת לשרת, ולכן התוצאה לא נשמרה.";
});

showScreen(current, { initial: true });
