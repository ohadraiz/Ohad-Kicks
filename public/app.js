// פנדל הזהב – ממשק, מצבים ואירועים.
// החישובים עצמם (תוצאה, ניקוד, שוער) נמצאים ב-game-logic.js.
// פעולות הרשת (התחברות, כינוי, שמירה, לוח) נמצאות ב-firebase.js.

import * as Logic from "./game-logic.js";
import * as Net from "./firebase.js";

const NICK_MIN = 2;
const NICK_MAX = 16;
const NICK_STORAGE_KEY = "golden-penalty:nickname";
const HARD_STORAGE_KEY = "golden-penalty:hard";
const RESULT_HOLD_MS = 1200;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const $ = (id) => document.getElementById(id);

const screens = new Map(
  [...document.querySelectorAll("[data-screen]")].map((el) => [el.dataset.screen, el])
);

const announcer = $("announcer");

const SCREEN_NAMES = {
  home: "מסך פתיחה",
  nickname: "בחירת כינוי",
  game: "משחק. בעיטה 1 מתוך 10",
  summary: "סיכום הסבב",
  leaderboard: "לוח המובילים",
};

let current = "home";

/** מכריז הודעה למקריאי מסך. */
function announce(text) {
  announcer.textContent = "";
  requestAnimationFrame(() => { announcer.textContent = text; });
}

/** מציג מסך אחד ומעביר את המיקוד לכותרת שלו. */
function showScreen(name, { initial = false } = {}) {
  const next = screens.get(name);
  if (!next) return;
  if (current === "game" && name !== "game") stopRound();
  for (const [key, el] of screens) el.hidden = key !== name;
  current = name;

  if (!initial) {
    const heading = next.querySelector("[tabindex='-1']");
    if (heading) heading.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    announce(SCREEN_NAMES[name] ?? "");
  }

  if (name === "nickname") prefillNickname();
  if (name === "game") startRound();
  if (name === "leaderboard") showLeaderboard();
}

document.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-go]");
  if (!btn) return;
  showScreen(btn.dataset.go);
});

// ---------- כינוי ----------
const nickForm = $("nickname-form");
const hardToggle = $("hard-mode");
try {
  hardToggle.checked = localStorage.getItem(HARD_STORAGE_KEY) === "1";
} catch {
  // localStorage חסום: מתחילים ברמה הרגילה
}
hardToggle.addEventListener("change", () => {
  try {
    localStorage.setItem(HARD_STORAGE_KEY, hardToggle.checked ? "1" : "0");
  } catch {
    // לא קריטי
  }
});
const nickInput = $("nickname-input");
const nickError = $("nickname-error");

function validateNickname(raw) {
  const value = raw.trim();
  if (value.length === 0) return "צריך להקליד כינוי.";
  if (value.length < NICK_MIN) return `הכינוי קצר מדי. צריך לפחות ${NICK_MIN} תווים.`;
  if (value.length > NICK_MAX) return `הכינוי ארוך מדי. מותר עד ${NICK_MAX} תווים.`;
  // הכינוי משמש כמזהה במאגר, שבו אסור לוכסן
  if (/[/\\]/.test(value)) return "אי אפשר להשתמש בלוכסן (/) בכינוי.";
  if (!/[\p{L}\p{N}]/u.test(value)) return "הכינוי צריך לכלול לפחות אות או ספרה אחת.";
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

const nickSubmit = $("nickname-submit");
let nickClaimed = false; // הכינוי הנוכחי נתפס בשרת לשחקן הזה

nickForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (nickSubmit.disabled) return;
  const error = validateNickname(nickInput.value);
  if (error) {
    showNickError(error);
    nickInput.focus();
    return;
  }
  // תפיסת הכינוי בשרת. בלי חיבור משחקים במצב הדגמה, ותופסים את הכינוי בשמירה
  nickClaimed = false;
  if (Net.isOnline()) {
    nickSubmit.disabled = true;
    const label = nickSubmit.textContent;
    nickSubmit.textContent = "בודק כינוי…";
    const claim = await Net.claimNickname(nickInput.value);
    nickSubmit.disabled = false;
    nickSubmit.textContent = label;
    if (!claim.ok) {
      showNickError(
        claim.code === "taken"
          ? "הכינוי תפוס, בחר כינוי אחר."
          : "לא הצלחנו לבדוק את הכינוי מול השרת. בדוק את החיבור ונסה שוב."
      );
      nickInput.focus();
      return;
    }
    nickClaimed = true;
  }
  const nickname = nickInput.value.trim();
  nickInput.value = nickname;
  try {
    localStorage.setItem(NICK_STORAGE_KEY, nickname);
  } catch {
    // לא קריטי
  }
  showScreen("game");
});

// ---------- גאומטריית הזירה (יחידות ה-viewBox של ה-SVG) ----------
const arena = $("arena");
const GOAL = { centerX: 200, lineY: 236, halfWidth: 139, height: 95 };
const BALL_HOME = { x: 200, y: 415 };
// משיכה אחורה: מרחק המשיכה (ביחידות SVG) שנותן עוצמה מלאה
const MAX_PULL = 90;
const GRAB_RADIUS = 70;

const toSvg = (p) => ({
  x: GOAL.centerX + p.x * GOAL.halfWidth,
  y: GOAL.lineY - p.y * GOAL.height,
});
const toGoal = (s) => ({
  x: (s.x - GOAL.centerX) / GOAL.halfWidth,
  y: (GOAL.lineY - s.y) / GOAL.height,
});

const AIM_BOX = {
  minX: toSvg({ x: -Logic.LIMITS.maxX, y: 0 }).x,
  maxX: toSvg({ x: Logic.LIMITS.maxX, y: 0 }).x,
  minY: toSvg({ x: 0, y: Logic.LIMITS.maxY }).y,
  maxY: BALL_HOME.y,
};
// "אלכסון הזירה": מהכדור לפינה הרחוקה של אזור השחרור המותר
const POWER_REFERENCE = Math.hypot(AIM_BOX.maxX - BALL_HOME.x, BALL_HOME.y - AIM_BOX.minY);

function clientToSvg(event) {
  const pt = arena.createSVGPoint();
  pt.x = event.clientX;
  pt.y = event.clientY;
  return pt.matrixTransform(arena.getScreenCTM().inverse());
}

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// ---------- רכיבי המשחק ----------
const ball = $("ball");
const keeper = $("keeper");
const aim = $("aim");
// ב-SVG המאפיין hidden לא עובד מקוד, לכן משנים את התכונה עצמה
const showAim = (visible) => aim.toggleAttribute("hidden", !visible);
const aimLine = $("aim-line");
const aimTarget = $("aim-target");
const power = $("power");
const powerFill = $("power-fill");
const powerValue = $("power-value");
const statusText = $("game-status");
const resultBox = $("result");
const resultTitle = $("result-title");
const resultPoints = $("result-points");
const hudKick = $("hud-kick");
const hudScore = $("hud-score");
const hudStreak = $("hud-streak");

const RESULT_TEXT = {
  goal: { icon: "⚽", title: "גול!" },
  save: { icon: "🧤", title: "השוער הציל!" },
  post: { icon: "🥅", title: "עמוד!" },
  miss: { icon: "↗", title: "החטאה!" },
  weak: { icon: "↓", title: "חלש מדי" },
};
const LINE_LABEL = { goal: "גול", corner: "פינה", edge: "קצה", streak: "רצף" };

// מחשב עם עכבר ומקלדת: מציגים גם את הוראת החיצים
const hasKeyboard = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
const STATUS = {
  ready: hasKeyboard
    ? "משוך את הכדור אחורה ושחרר, או כוון בחיצים ובעט במקש רווח."
    : "משוך את הכדור אחורה ושחרר כדי לבעוט.",
  aiming: "שחרר כדי לבעוט. משיכה ארוכה = בעיטה חזקה. חזרה לכדור מבטלת.",
  keyAiming: "ימינה ושמאלה: כיוון. למעלה ולמטה: עוצמה. רווח: בעיטה.",
  forward: "משוך אחורה, לא קדימה.",
  flight: "הכדור באוויר…",
};

// ---------- מצב הסבב ----------
let round = null;     // מצב מ-game-logic
let phase = "idle";   // idle | ready | aiming | flight | result
let matchId = null;
let roundStartedAt = 0;
let token = 0;        // מבטל אנימציות של סבב שהסתיים
let drag = null;
let lastStats = null;
let hardMode = false;  // רמה קשה: בלי קו כיוון לפני הבעיטה
let keyAim = null;     // כיוון בחיצים: { angle, power }

function startRound() {
  token++;
  round = Logic.newRound();
  matchId = crypto.randomUUID();
  roundStartedAt = performance.now();
  lastStats = null;
  keyAim = null;
  hardMode = hardToggle.checked;
  resetPitch();
  updateHud();
  setPhase("ready");
}

function stopRound() {
  token++;
  phase = "idle";
  drag = null;
  showAim(false);
  showPull(false);
  arena.classList.remove("is-dragging");
}

function setPhase(next) {
  phase = next;
  // הרמז "משוך אחורה" מוצג רק כשהכדור מחכה לבעיטה
  $("pull-hint").toggleAttribute("hidden", next !== "ready");
  if (STATUS[next]) statusText.textContent = STATUS[next];
}

function updateHud() {
  hudKick.textContent = String(Math.min(round.kick + 1, Logic.KICKS_PER_ROUND));
  hudScore.textContent = String(round.score);
  hudStreak.textContent = String(round.streak);
}

function resetPitch() {
  setBall(BALL_HOME, 1);
  setKicker(0);
  setKeeper(Logic.KEEPER.home, 0, "ready");
  showAim(false);
  showPull(false);
  resultBox.hidden = true;
  setPowerMeter(0);
}

const ballShadow = $("ball-shadow");

// ---------- הבועט ----------
const kicker = $("kicker");
const kickerLeg = $("kicker-leg");
const KICKER_HOME = { x: 132, y: 505 };
const KICKER_PLANT = { x: 163, y: 452 }; // רגל העמידה ליד הכדור
const KICKER_RUN_MS = 220;

/** run: 0 בעמידה, 1 ליד הכדור. lean: הישענות לאחור בזמן משיכה (0–1). swing: הנפת הרגל. */
function setKicker(run, lean = 0, swing = 0) {
  const x = KICKER_HOME.x + (KICKER_PLANT.x - KICKER_HOME.x) * run - 6 * lean;
  const y = KICKER_HOME.y + (KICKER_PLANT.y - KICKER_HOME.y) * run + 5 * lean;
  const scale = 1 - 0.12 * run;
  kicker.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${scale.toFixed(3)}) rotate(${(-8 * lean).toFixed(1)})`);
  // הרגל נמשכת אחורה עם העוצמה ונזרקת קדימה בבעיטה
  kickerLeg.setAttribute("transform", `rotate(${(28 * lean - 50 * swing).toFixed(1)} 8 -40)`);
}

/** ריצה קצרה לכדור והנפת רגל, במקביל לתחילת מעוף הכדור. */
function animateKicker() {
  if (reducedMotion.matches) {
    setKicker(1, 0, 1);
    return;
  }
  const myToken = token;
  const startAt = performance.now();
  function frame(now) {
    if (myToken !== token) return;
    const t = Math.min(1, (now - startAt) / KICKER_RUN_MS);
    setKicker(easeOut(t), 0, Math.max(0, (t - 0.5) / 0.5));
    if (t < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/** groundY: איפה הכדור היה על הדשא בלי הקשת, כדי שהצל יישאר על הקרקע. */
function setBall(p, scale, groundY = p.y, spin = 0) {
  ball.setAttribute(
    "transform",
    `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${scale.toFixed(3)}) rotate(${spin.toFixed(0)})`
  );
  const lift = Math.max(0, groundY - p.y);
  ballShadow.setAttribute("cx", p.x.toFixed(1));
  ballShadow.setAttribute("cy", (groundY + 18 * scale).toFixed(1));
  ballShadow.setAttribute("rx", (18 * scale).toFixed(1));
  ballShadow.setAttribute("ry", (5 * scale).toFixed(1));
  ballShadow.setAttribute("fill-opacity", (0.35 * Math.max(0.3, 1 - lift / 40)).toFixed(2));
}

// ---------- קהל ביציע: נוצר פעם אחת, עם אקראיות קבועה כדי שייראה אותו דבר בכל טעינה ----------
function drawCrowd() {
  const group = $("crowd");
  // בלי כתום: הכתום שמור לשוער
  const shirts = ["#2B4C8C", "#A8342A", "#C99A2E", "#C9D2E0", "#3E7C59", "#7A8BA8", "#1F335E", "#2F7F86"];
  const skins = ["#D49A6D", "#B57A4E", "#8C5A3C", "#E7BE95"];
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const ns = "http://www.w3.org/2000/svg";
  const frag = document.createDocumentFragment();
  const rows = [26, 64, 102, 140, 178];
  rows.forEach((rowY, r) => {
    const size = 4.2 + r * 0.6;          // שורות קרובות יותר גדולות יותר
    const step = size * 2.5;
    for (let x = -4 + rand() * step; x < 404; x += step * (0.85 + rand() * 0.35)) {
      const y = rowY + (rand() - 0.5) * 3;
      const body = document.createElementNS(ns, "rect");
      body.setAttribute("x", (x - size).toFixed(1));
      body.setAttribute("y", (y + size * 0.6).toFixed(1));
      body.setAttribute("width", (size * 2).toFixed(1));
      body.setAttribute("height", (size * 2.2).toFixed(1));
      body.setAttribute("rx", (size * 0.8).toFixed(1));
      body.setAttribute("fill", shirts[Math.floor(rand() * shirts.length)]);
      const head = document.createElementNS(ns, "circle");
      head.setAttribute("cx", x.toFixed(1));
      head.setAttribute("cy", y.toFixed(1));
      head.setAttribute("r", (size * 0.62).toFixed(1));
      head.setAttribute("fill", skins[Math.floor(rand() * skins.length)]);
      frag.append(body, head);
    }
  });
  group.append(frag);
}
drawCrowd();

// מרכז הגוף של השוער נמצא 48 יחידות מעל כפות הרגליים (לפני ההקטנה ל-0.95)
const KEEPER_SCALE = 0.95;
const KEEPER_BODY_OFFSET = 48;
function setKeeper(pos, angle, pose) {
  const c = toSvg(pos);
  keeper.setAttribute(
    "transform",
    `translate(${c.x.toFixed(1)} ${c.y.toFixed(1)}) rotate(${angle.toFixed(1)}) scale(${KEEPER_SCALE}) translate(0 ${KEEPER_BODY_OFFSET})`
  );
  if (pose && keeper.dataset.pose !== pose) keeper.dataset.pose = pose;
}

/** זווית הגוף בצלילה: נמוכה כמעט שוכבת, גבוהה באלכסון, מרכז בלי סיבוב. */
function diveAngle(dive, progress) {
  if (dive.side === "center") return 0;
  const max = dive.key.endsWith("low") ? 78 : 55;
  return (dive.side === "left" ? -1 : 1) * max * progress;
}

function setPowerMeter(value) {
  const pct = Math.round(value * 100);
  powerFill.style.width = `${pct}%`;
  powerValue.textContent = `${pct}%`;
}

// ---------- גרירה ----------
// הכדור עף הפוך לכיוון המשיכה. משיכה של MAX_PULL שווה לגרירה מלאה
// בשיטה הקודמת, כך שהעוצמה והיעד מחושבים באותה לוגיקה.
function pullFromEvent(event) {
  const finger = clientToSvg(event);
  // אי אפשר למשוך קדימה: אצבע לפני הכדור לא נותנת בעיטה
  if (finger.y < BALL_HOME.y) return { finger, pull: 0, aim: { ...BALL_HOME }, forward: true };
  const dx = BALL_HOME.x - finger.x;
  const dy = BALL_HOME.y - finger.y;
  const length = Math.hypot(dx, dy);
  const pull = Math.min(length, MAX_PULL) / MAX_PULL;
  const scale = length > 0 ? (pull * POWER_REFERENCE) / length : 0;
  return {
    finger,
    pull,
    aim: {
      x: clamp(BALL_HOME.x + dx * scale, AIM_BOX.minX, AIM_BOX.maxX),
      y: clamp(BALL_HOME.y + dy * scale, AIM_BOX.minY, AIM_BOX.maxY),
    },
  };
}

const pullGroup = $("pull");
const pullBand = $("pull-band");
const pullRing = $("pull-ring");
// ב-SVG המאפיין hidden לא עובד מקוד, לכן משנים את התכונה עצמה
const showPull = (visible) => pullGroup.toggleAttribute("hidden", !visible);

/** החיווי על הכדור: טבעת עוצמה, ובמשיכה גם גומייה לאצבע (לא ברמה הקשה). */
function drawPull(value, finger = null) {
  showPull(true);
  setKicker(0, value);
  pullRing.setAttribute("stroke-dasharray", `${Math.round(value * 100)} 100`);
  const end = finger && !hardMode ? finger : BALL_HOME;
  pullBand.setAttribute("x2", end.x.toFixed(1));
  pullBand.setAttribute("y2", end.y.toFixed(1));
}

function powerFor(aimPoint) {
  return Logic.powerFromDrag(aimPoint.x - BALL_HOME.x, aimPoint.y - BALL_HOME.y, POWER_REFERENCE);
}

function drawAim(aimPoint, { reveal = false } = {}) {
  // ברמה הקשה הקו והסמן מוסתרים עד אחרי הבעיטה
  showAim(!hardMode || reveal);
  aimLine.setAttribute("d", `M${BALL_HOME.x} ${BALL_HOME.y} L${aimPoint.x.toFixed(1)} ${aimPoint.y.toFixed(1)}`);
  aimTarget.setAttribute("cx", aimPoint.x.toFixed(1));
  aimTarget.setAttribute("cy", aimPoint.y.toFixed(1));
  setPowerMeter(powerFor(aimPoint));
}

arena.addEventListener("pointerdown", (event) => {
  if (phase !== "ready" || !event.isPrimary) return;
  const p = clientToSvg(event);
  if (Math.hypot(p.x - BALL_HOME.x, p.y - BALL_HOME.y) > GRAB_RADIUS) return;
  event.preventDefault();
  arena.setPointerCapture(event.pointerId);
  drag = { pointerId: event.pointerId };
  arena.classList.add("is-dragging");
  setPhase("aiming");
  setPowerMeter(0);
  drawPull(0);
  vibrate(8);
});

arena.addEventListener("pointermove", (event) => {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const { finger, pull, aim: aimPoint, forward } = pullFromEvent(event);
  statusText.textContent = forward ? STATUS.forward : STATUS.aiming;
  if (pull < Logic.POWER.weak) {
    showAim(false); // קרוב לכדור: אין בעיטה
    setPowerMeter(0);
    drawPull(0, finger);
    return;
  }
  drawAim(aimPoint);
  drawPull(pull, finger);
});

arena.addEventListener("pointerup", (event) => {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const { pull, aim: aimPoint } = pullFromEvent(event);
  endDrag();
  // שחרור ליד הכדור מבטל את הבעיטה
  if (pull < Logic.POWER.weak) {
    setPowerMeter(0);
    setPhase("ready");
    return;
  }
  kick(aimPoint);
});

arena.addEventListener("pointercancel", () => {
  if (!drag) return;
  endDrag();
  setPowerMeter(0);
  setPhase("ready");
});

function endDrag() {
  drag = null;
  showAim(false);
  showPull(false);
  setKicker(0);
  arena.classList.remove("is-dragging");
}

// ---------- חיצים במקלדת ----------
// ימינה ושמאלה מסובבים את הכיוון, למעלה ולמטה משנים את העוצמה.
// נקודת היעד היא כמו בגרירה: בכיוון שנבחר ובמרחק שתלוי בעוצמה.
const KEY_AIM = { angleStep: 3, maxAngle: 60, powerStep: 0.04, start: { angle: 0, power: 0.55 } };

function keyAimPoint({ angle, power: p }) {
  const rad = (angle * Math.PI) / 180;
  const r = p * POWER_REFERENCE;
  return {
    x: clamp(BALL_HOME.x + Math.sin(rad) * r, AIM_BOX.minX, AIM_BOX.maxX),
    y: clamp(BALL_HOME.y - Math.cos(rad) * r, AIM_BOX.minY, AIM_BOX.maxY),
  };
}

const ARROWS = {
  ArrowLeft: { angle: -1 },
  ArrowRight: { angle: 1 },
  ArrowUp: { power: 1 },
  ArrowDown: { power: -1 },
};

document.addEventListener("keydown", (event) => {
  if (screens.get("game").hidden || exitDialog.open || drag) return;
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const move = ARROWS[event.key];
  if (move && (phase === "ready" || phase === "aiming")) {
    event.preventDefault();
    if (!keyAim || phase === "ready") keyAim = { ...(keyAim ?? KEY_AIM.start) };
    keyAim.angle = clamp(keyAim.angle + (move.angle ?? 0) * KEY_AIM.angleStep, -KEY_AIM.maxAngle, KEY_AIM.maxAngle);
    keyAim.power = clamp(keyAim.power + (move.power ?? 0) * KEY_AIM.powerStep, 0, 1);
    if (phase === "ready") setPhase("aiming");
    statusText.textContent = STATUS.keyAiming;
    const point = keyAimPoint(keyAim);
    drawAim(point);
    drawPull(powerFor(point));
    return;
  }
  // רווח או Enter בועטים, אבל לא כשהפוקוס על כפתור (שם הם לוחצים על הכפתור)
  const isKickKey = event.key === " " || event.key === "Enter";
  if (isKickKey && phase === "aiming" && keyAim && !event.target.closest("button, a, input")) {
    event.preventDefault();
    showAim(false);
    showPull(false);
    kick(keyAimPoint(keyAim));
    return;
  }
  if (event.key === "Escape" && phase === "aiming" && keyAim) {
    event.preventDefault();
    showAim(false);
    showPull(false);
    setKicker(0);
    setPowerMeter(0);
    setPhase("ready");
  }
});

// ---------- בעיטה ----------
function vibrate(pattern) {
  if (reducedMotion.matches || !navigator.vibrate) return;
  try { navigator.vibrate(pattern); } catch { /* לא נתמך */ }
}

function kick(aimPoint) {
  const kickPower = powerFor(aimPoint);
  const target = toGoal(aimPoint);
  const kickNumber = round.kick + 1;
  const dive = Logic.chooseDive(kickNumber, round.sides);
  const result = Logic.resolveKick({ target, power: kickPower, dive });
  const scored = Logic.scoreKick({
    outcome: result.outcome,
    point: result.point,
    power: kickPower,
    streakBefore: round.streak,
  });

  setPhase("flight");
  animateKicker();
  // ברמה הקשה מראים את המסלול רק עכשיו, אחרי הבעיטה
  if (hardMode) drawAim(aimPoint, { reveal: true });
  vibrate(15);
  const myToken = token;
  animateKick({ result, dive, kickPower }).then(() => {
    if (myToken !== token) return;
    round = Logic.applyKick(round, { outcome: result.outcome, point: result.point, ...scored });
    showResult(result.outcome, scored);
    if (result.outcome === Logic.OUTCOME.goal) vibrate([40, 60, 40]);
    setTimeout(() => {
      if (myToken !== token) return;
      if (Logic.isRoundOver(round)) {
        finishRound();
      } else {
        resetPitch();
        updateHud();
        setPhase("ready");
      }
    }, RESULT_HOLD_MS);
  });
}

const easeOut = (t) => 1 - (1 - t) * (1 - t);

/** מעוף הכדור ותנועת השוער. השוער מצויר לפי אותה פונקציה שקבעה את התוצאה. */
function animateKick({ result, dive, kickPower }) {
  const flightMs = result.flightMs;
  const weak = result.outcome === Logic.OUTCOME.weak;
  const end = weak
    ? {
        x: BALL_HOME.x + (toSvg(result.point).x - BALL_HOME.x) * 0.45,
        y: BALL_HOME.y + (toSvg(result.point).y - BALL_HOME.y) * 0.45,
      }
    : toSvg(result.point);
  const endScale = weak ? 0.85 : 0.55;
  const arc = weak ? 0 : 10 + 18 * kickPower;
  const duration = reducedMotion.matches ? 0 : flightMs;
  const myToken = token;

  return new Promise((resolve) => {
    const startAt = performance.now();
    function frame(now) {
      if (myToken !== token) return resolve();
      const elapsed = duration === 0 ? flightMs : Math.min(now - startAt, duration);
      const t = duration === 0 ? 1 : elapsed / duration;
      const e = easeOut(t);
      const groundY = BALL_HOME.y + (end.y - BALL_HOME.y) * e;
      setBall(
        { x: BALL_HOME.x + (end.x - BALL_HOME.x) * e, y: groundY - Math.sin(Math.PI * t) * arc },
        1 + (endScale - 1) * e,
        // הצל נשאר על הדשא: יורד ממקום הכדור עד קו השער ולא עולה איתו לגובה
        Math.max(groundY, BALL_HOME.y + (GOAL.lineY - BALL_HOME.y) * e)
      );
      const k = Logic.keeperPositionAt(dive, elapsed);
      setKeeper(k, diveAngle(dive, k.progress), k.progress > 0 ? "reach" : "ready");
      if (t < 1) requestAnimationFrame(frame);
      else {
        // בפגיעה במסגרת מחכים שהכדור יתגלגל חזרה, ורק אז מציגים את התוצאה
        afterImpact(result, end).then(resolve);
      }
    }
    requestAnimationFrame(frame);
  });
}

/** מה קורה מיד אחרי ההגעה: כדור שנהדף, ותגובת השוער. */
function afterImpact(result, end) {
  const k = result.keeper;
  if (result.outcome === Logic.OUTCOME.post) return reboundFromFrame(end, result.point);
  switch (result.outcome) {
    case Logic.OUTCOME.save:
      setBall({ x: end.x, y: GOAL.lineY + 14 }, 0.6);
      setKeeper({ x: k.x, y: Logic.KEEPER.home.y }, 0, "clap");
      break;
    case Logic.OUTCOME.goal:
      setKeeper({ x: k.x, y: Logic.KEEPER.home.y }, 0, "head");
      break;
    default:
      break;
  }
  return Promise.resolve();
}

/**
 * פגיעה בעמוד או במשקוף: הכדור נופל לדשא, קופץ קצת ומתגלגל חזרה לכיוון הבועט.
 * מהעמוד הוא נהדף פנימה, מהמשקוף הוא יורד כמעט ישר.
 */
const REBOUND_MS = 1000;
function reboundFromFrame(end, point) {
  const hitBar = Math.abs(point.y - 1) <= Logic.FRAME_MARGIN + 1e-9 && Math.abs(point.x) < 1 - Logic.FRAME_MARGIN;
  const groundStart = GOAL.lineY + 6;
  const stop = {
    x: hitBar ? end.x + (BALL_HOME.x - end.x) * 0.15 : end.x + (BALL_HOME.x - end.x) * 0.35,
    y: GOAL.lineY + 152, // מתחת לחלון התוצאה, כמעט חזרה לבועט
  };
  const startHeight = groundStart - end.y;
  if (reducedMotion.matches) {
    setBall(stop, 0.92, stop.y);
    return Promise.resolve();
  }
  const myToken = token;
  const startAt = performance.now();
  return new Promise((resolve) => requestAnimationFrame(function frame(now) {
    if (myToken !== token) return resolve();
    const t = Math.min(1, (now - startAt) / REBOUND_MS);
    const roll = easeOut(t);
    const groundY = groundStart + (stop.y - groundStart) * roll;
    // נפילה מהגובה של המסגרת, ואחריה קפיצה קטנה שהולכת ודועכת
    const fall = startHeight * Math.max(0, 1 - t / 0.3) ** 2;
    const bounce = t > 0.3 ? 14 * Math.abs(Math.sin(((t - 0.3) / 0.7) * Math.PI * 2)) * (1 - t) : 0;
    const x = end.x + (stop.x - end.x) * roll;
    setBall({ x, y: groundY - fall - bounce }, 0.55 + 0.37 * roll, groundY, -720 * roll);
    if (t < 1) requestAnimationFrame(frame);
    else resolve();
  }));
}

function showResult(outcome, scored) {
  const text = RESULT_TEXT[outcome];
  resultTitle.textContent = `${text.icon} ${text.title}`;
  resultPoints.replaceChildren();
  const lines = scored.lines.length ? scored.lines : [{ key: null, points: 0 }];
  for (const line of lines) {
    const li = document.createElement("li");
    const label = document.createElement("span");
    const value = document.createElement("bdi");
    if (line.key) {
      label.textContent = LINE_LABEL[line.key];
      value.textContent = line.key === "goal" ? String(line.points) : `+${line.points}`;
    } else {
      label.textContent = "נקודות";
      value.textContent = "0";
    }
    li.append(label, value);
    resultPoints.append(li);
  }
  resultBox.classList.toggle("is-goal", outcome === Logic.OUTCOME.goal);
  resultBox.classList.toggle("is-fail", outcome !== Logic.OUTCOME.goal);
  resultBox.hidden = false;

  hudScore.textContent = String(round.score);
  hudStreak.textContent = String(round.streak);
  setPhase("result");
  statusText.textContent = Logic.isRoundOver(round) ? "זו הייתה הבעיטה האחרונה." : "עוד רגע הבעיטה הבאה.";

  const spoken = scored.lines.map((l) => `${LINE_LABEL[l.key]} ${l.points}`).join(", ");
  announce(`${text.title} ${spoken || "0 נקודות"}. סך הכול ${round.score}.`);
}

function finishRound() {
  lastStats = Logic.roundStats(round, performance.now() - roundStartedAt);
  stopRound();
  fillSummary();
  showScreen("summary");
}

// ---------- יציאה באמצע סבב ----------
const exitDialog = $("exit-dialog");

$("exit-round").addEventListener("click", () => exitDialog.showModal());
$("exit-cancel").addEventListener("click", () => exitDialog.close());
$("exit-confirm").addEventListener("click", () => {
  exitDialog.close();
  showScreen("home");
});

// ---------- סיכום ----------
function fillSummary() {
  const s = lastStats;
  if (!s) return;
  $("sum-score").textContent = String(s.score);
  $("sum-goals").textContent = String(s.goals);
  $("sum-on-target").textContent = String(s.shotsOnTarget);
  $("sum-accuracy").textContent = String(s.accuracy);
  $("sum-streak").textContent = String(s.bestStreak);
  $("sum-duration").textContent = String(s.durationSec);
  $("sum-nickname").textContent = nickInput.value.trim() || "—";
  savedMatch = null;
  saveButton.disabled = false;
  if (Net.isOnline()) {
    saveButton.textContent = SAVE_LABEL;
    setSaveStatus("");
  } else {
    // מצב הדגמה: אפשר לנסות להתחבר שוב ולשמור את אותו סבב
    saveButton.textContent = "התחבר ושמור";
    setSaveStatus("אין חיבור לשרת, ולכן התוצאה עוד לא נשמרה.", "error");
  }
}

/** כשהסבב התחיל בלי חיבור: מתחבר לשרת ותופס את הכינוי לפני השמירה. מחזיר true אם אפשר לשמור. */
async function goOnlineForSave() {
  setSaveStatus("מתחבר לשרת…");
  if (!(await connectToServer())) {
    saveButton.disabled = false;
    setSaveStatus("עדיין אין חיבור לשרת. התוצאה לא נשמרה. נסה שוב בעוד רגע.", "error");
    return false;
  }
  const claim = await Net.claimNickname(nickInput.value);
  if (claim.ok) {
    nickClaimed = true;
    return true;
  }
  if (claim.code === "taken") {
    setSaveStatus("הכינוי הזה כבר שייך לשחקן אחר, ולכן אי אפשר לשמור את הסבב בשמו.", "error");
  } else {
    saveButton.disabled = false;
    setSaveStatus("לא הצלחנו לבדוק את הכינוי מול השרת. התוצאה לא נשמרה. נסה שוב.", "error");
  }
  return false;
}

// ---------- שמירה ----------
const saveButton = $("save-score");
const saveStatus = $("save-status");
const SAVE_LABEL = saveButton.textContent;
let savedMatch = null; // matchId של הסבב שכבר נשמר

function setSaveStatus(text, kind = "") {
  saveStatus.textContent = text;
  saveStatus.classList.toggle("is-ok", kind === "ok");
  saveStatus.classList.toggle("is-error", kind === "error");
}

saveButton.addEventListener("click", async () => {
  if (!lastStats || saveButton.disabled) return;
  if (savedMatch === matchId) {
    setSaveStatus("התוצאה כבר נשמרה.", "ok");
    return;
  }
  saveButton.disabled = true; // מיד, כדי שלחיצה כפולה לא תשמור פעמיים
  const myMatch = matchId;
  if (!nickClaimed && !(await goOnlineForSave())) return;
  if (myMatch !== matchId) return;
  const result = await Net.saveScore(
    { matchId: myMatch, nickname: nickInput.value, stats: lastStats },
    (attempt, total) => setSaveStatus(attempt === 1 ? "שומר…" : `מנסה שוב ${attempt - 1}/${total - 1}…`)
  );
  if (myMatch !== matchId) return; // השחקן כבר התחיל סבב חדש
  if (result.ok) {
    savedMatch = myMatch;
    saveButton.textContent = "נשמר";
    setSaveStatus(result.already ? "התוצאה כבר נשמרה." : "נשמר! התוצאה בלוח המובילים.", "ok");
    announce("התוצאה נשמרה");
  } else {
    saveButton.disabled = false;
    saveButton.textContent = "נסה שוב";
    setSaveStatus(
      result.code === "permission-denied"
        ? "השרת דחה את השמירה. התוצאה לא נשמרה."
        : "השמירה נכשלה, התוצאה לא נשמרה. בדוק את החיבור ולחץ \"נסה שוב\".",
      "error"
    );
  }
});

// ---------- לוח מובילים ----------
const boardList = $("board-list");
const boardState = $("board-state");
const boardRetry = $("board-retry");
const dateFormat = new Intl.DateTimeFormat("he-IL", { day: "numeric", month: "numeric", year: "2-digit" });

async function showLeaderboard() {
  boardList.replaceChildren();
  boardRetry.hidden = true;
  if (!Net.isOnline()) {
    boardState.textContent = "אין חיבור לשרת, ולכן אי אפשר להציג את הלוח כרגע.";
    boardRetry.hidden = false;
    return;
  }
  boardState.hidden = false;
  boardState.textContent = "טוען את הלוח…";
  const result = await Net.loadLeaderboard();
  if (current !== "leaderboard") return;
  if (!result.ok) {
    boardState.textContent = "לא הצלחנו לטעון את הלוח.";
    boardRetry.hidden = false;
    return;
  }
  if (result.rows.length === 0) {
    boardState.textContent = "עוד אין תוצאות בלוח. שחק סבב ושמור את התוצאה כדי להיות הראשון.";
    return;
  }
  boardState.hidden = true;
  result.rows.forEach((row, i) => {
    const li = document.createElement("li");
    li.className = "board-row" + (row.mine ? " is-me" : "");
    const rank = document.createElement("span");
    rank.className = "board-rank";
    rank.textContent = String(i + 1);
    const who = document.createElement("span");
    const name = document.createElement("span");
    name.className = "board-name";
    name.textContent = row.nickname + (row.mine ? " (אתה)" : "");
    const meta = document.createElement("span");
    meta.className = "board-meta";
    const date = row.date ? `, ${dateFormat.format(row.date)}` : "";
    meta.textContent = `${row.goals}/10 גולים, רצף שיא ${row.bestStreak}${date}`;
    who.append(name, meta);
    const score = document.createElement("span");
    score.className = "board-score";
    score.textContent = String(row.score);
    li.append(rank, who, score);
    boardList.append(li);
  });
}

boardRetry.addEventListener("click", async () => {
  if (!Net.isOnline()) await connectToServer();
  showLeaderboard();
});

// ---------- חיבור לשרת ----------
const netBox = $("net-box");
const netStatus = $("net-status");
const netRetry = $("net-retry");

async function connectToServer() {
  netRetry.disabled = true;
  const result = await Net.connect();
  netRetry.disabled = false;
  if (result.ok) {
    netBox.hidden = true;
    return true;
  }
  netStatus.textContent =
    result.code === "not-configured"
      ? "המשחק עוד לא מחובר לשרת. אפשר לשחק, אבל התוצאות לא יישמרו."
      : "אין חיבור לשרת. אפשר לשחק, ובסוף הסבב לנסות להתחבר ולשמור.";
  netBox.hidden = false;
  return false;
}

netRetry.addEventListener("click", connectToServer);
connectToServer();

showScreen(current, { initial: true });
