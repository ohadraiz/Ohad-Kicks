// פנדל הזהב – לוגיקת המשחק.
// פונקציות טהורות בלבד: בלי DOM, בלי רשת ובלי מצב גלובלי.
// מקור הכללים: PRD.md סעיפים 2.3–2.8.
//
// מרחב מנורמל ביחס לפתח השער:
//   x: מ-1- (העמוד השמאלי) עד 1+ (העמוד הימני)
//   y: מ-0 (קו השער) עד 1 (המשקוף)

export const KICKS_PER_ROUND = 10;
export const MAX_SCORE = 1510;

export const LIMITS = { maxX: 1.3, maxY: 1.25 };
export const FRAME_MARGIN = 0.04;
const EPS = 1e-9;

export const POWER = { weak: 0.15 };
export const FLIGHT_MS = { slow: 750, fast: 420 };

export const POINTS = { goal: 100, corner: 30, edge: 15, streakStep: 10, streakCap: 30 };

// השוער: נקודת עמידה, יעדי צלילה, מהירות ואליפסת כיסוי (ביחידות המרחב המנורמל)
export const KEEPER = {
  home: { x: 0, y: 0.42 },
  targets: {
    // יעדי הצלילה לצדדים הם הפינות עצמן
    "left-low": { x: -0.88, y: 0.18 },
    "left-high": { x: -0.88, y: 0.82 },
    "right-low": { x: 0.88, y: 0.18 },
    "right-high": { x: 0.88, y: 0.82 },
    center: { x: 0, y: 0.55 },
    // ניחוש מוקדם: השוער עומד מראש באמצע הצד ומגיע לשתי הפינות שבו
    "left-guess": { x: -0.86, y: 0.35 },
    "right-guess": { x: 0.86, y: 0.35 },
  },
  diveMs: 300,
  reach: { rx: 0.32, ry: 0.38 },
  // "ניחוש מוקדם": לפעמים השוער בוחר צד מראש, זז כמעט מיד ומכסה את כל הצד
  anticipationMs: 100,
  guessReach: { rx: 0.3, ry: 0.45 },
  // מחקרים: רוב הבעיטות נמוכות, ושוערים מצילים נמוך הרבה יותר מגבוה
  lowDiveChance: 0.65,
};

export const OUTCOME = { goal: "goal", save: "save", miss: "miss", post: "post", weak: "weak" };

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

/** מגביל נקודת שחרור לתחום המותר. */
export function clampTarget({ x, y }) {
  return { x: clamp(x, -LIMITS.maxX, LIMITS.maxX), y: clamp(y, 0, LIMITS.maxY) };
}

/** עוצמה 0–1: אורך הגרירה חלקי אורך הייחוס (אלכסון הזירה). */
export function powerFromDrag(dx, dy, reference) {
  if (!(reference > 0)) return 0;
  return clamp(Math.hypot(dx, dy) / reference, 0, 1);
}

export const isWeak = (power) => power < POWER.weak;

/** זמן מעוף במילישניות: 750 בעוצמה המינימלית עד 420 במקסימלית, ליניארי. */
export function flightTime(power) {
  const p = clamp(power, POWER.weak, 1);
  const t = (p - POWER.weak) / (1 - POWER.weak);
  return FLIGHT_MS.slow - t * (FLIGHT_MS.slow - FLIGHT_MS.fast);
}

/** צד הבעיטה לפי x: שמאל, מרכז או ימין (שלישים של השער). */
export function sideOf(x) {
  if (x < -1 / 3) return "left";
  if (x > 1 / 3) return "right";
  return "center";
}

/** זמן תגובה ומשקלים לפי מספר הבעיטה (1–10). */
export function keeperProfile(kickNumber) {
  // מחקר Bar-Eli (2007): שוערים צוללים לצד ב-94% מהפנדלים ונשארים במרכז רק ב-6%
  if (kickNumber <= 3) return { reactionMs: 420, anticipation: 0.3, weights: { center: 0.2, left: 0.4, right: 0.4 } };
  if (kickNumber <= 7) return { reactionMs: 300, anticipation: 0.4, weights: { center: 0.14, left: 0.43, right: 0.43 } };
  return { reactionMs: 210, anticipation: 0.5, weights: { center: 0.14, left: 0.43, right: 0.43 }, habitReader: true };
}

/** הצד שחזר לפחות פעמיים ב-3 הבעיטות האחרונות (שמאל או ימין), או null. */
export function habitSide(previousSides) {
  const last = previousSides.slice(-3);
  for (const side of ["left", "right"]) {
    if (last.filter((s) => s === side).length >= 2) return side;
  }
  return null;
}

function pickWeighted(weights, r) {
  if (r < weights.center) return "center";
  if (r < weights.center + weights.left) return "left";
  return "right";
}

/**
 * בחירת צלילה. rand היא פונקציה שמחזירה מספר ב-[0,1) (בברירת מחדל Math.random).
 * מחזירה { side, target, reactionMs }.
 */
export function chooseDive(kickNumber, previousSides = [], rand = Math.random) {
  const profile = keeperProfile(kickNumber);
  let side = null;
  if (profile.habitReader) {
    const habit = habitSide(previousSides);
    if (habit && rand() < 0.7) side = habit;
  }
  // ניחוש מוקדם: השוער בוחר צד אקראי וזז כמעט מיד, בלי לחכות לבעיטה
  if (!side && rand() < profile.anticipation) {
    const guessSide = rand() < 0.5 ? "left" : "right";
    const key = guessSide + "-guess";
    return { side: guessSide, key, target: KEEPER.targets[key], reactionMs: KEEPER.anticipationMs, guessed: true };
  }
  if (!side) side = pickWeighted(profile.weights, rand());
  const height = side === "center" ? "" : rand() < KEEPER.lowDiveChance ? "-low" : "-high";
  const key = side === "center" ? "center" : side + height;
  return { side, key, target: KEEPER.targets[key], reactionMs: profile.reactionMs, guessed: false };
}

/** מיקום מרכז השוער elapsedMs אחרי הבעיטה. */
export function keeperPositionAt(dive, elapsedMs) {
  const progress = clamp((elapsedMs - dive.reactionMs) / KEEPER.diveMs, 0, 1);
  return {
    x: KEEPER.home.x + (dive.target.x - KEEPER.home.x) * progress,
    y: KEEPER.home.y + (dive.target.y - KEEPER.home.y) * progress,
    progress,
  };
}

/** האם הנקודה בתוך אליפסת הכיסוי של השוער. */
export function keeperCovers(keeper, point, reach = KEEPER.reach) {
  const dx = (point.x - keeper.x) / reach.rx;
  const dy = (point.y - keeper.y) / reach.ry;
  return dx * dx + dy * dy <= 1;
}

/** בדיקת עמוד או משקוף: בטווח 0.04 מהמסגרת (כולל 0.04 בדיוק). */
export function hitsFrame({ x, y }) {
  const ax = Math.abs(x);
  const nearPost = Math.abs(ax - 1) <= FRAME_MARGIN + EPS && y <= 1 + FRAME_MARGIN + EPS;
  const nearBar = Math.abs(y - 1) <= FRAME_MARGIN + EPS && ax <= 1 + FRAME_MARGIN + EPS;
  return nearPost || nearBar;
}

export function isOutside({ x, y }) {
  return Math.abs(x) > 1 + FRAME_MARGIN + EPS || y > 1 + FRAME_MARGIN + EPS;
}

/**
 * תוצאת בעיטה לפי הסדר: חלש מדי, עמוד, החטאה, הצלה, גול.
 * מחזירה { outcome, flightMs, keeper } כש-keeper הוא מיקום השוער ברגע ההגעה.
 */
export function resolveKick({ target, power, dive }) {
  const point = clampTarget(target);
  const flightMs = flightTime(power);
  const keeper = keeperPositionAt(dive, flightMs);
  let outcome;
  if (isWeak(power)) outcome = OUTCOME.weak;
  else if (hitsFrame(point)) outcome = OUTCOME.post;
  else if (isOutside(point)) outcome = OUTCOME.miss;
  else if (keeperCovers(keeper, point, dive.guessed ? KEEPER.guessReach : KEEPER.reach)) outcome = OUTCOME.save;
  else outcome = OUTCOME.goal;
  return { outcome, flightMs, keeper, point };
}

/** בונוס מיקום לגול: פינה 30, קצה 15, אחרת 0. */
export function zoneBonus({ x, y }) {
  const outerX = Math.abs(x) >= 0.8;
  const topY = y >= 0.75;
  const bottomY = y <= 0.25;
  if (outerX && (topY || bottomY)) return { type: "corner", points: POINTS.corner };
  if (outerX || topY) return { type: "edge", points: POINTS.edge };
  return { type: null, points: 0 };
}

export function streakBonus(streak) {
  return Math.min(POINTS.streakCap, POINTS.streakStep * Math.max(0, streak - 2));
}

/**
 * ניקוד בעיטה. streakBefore הוא אורך רצף הגולים לפני הבעיטה.
 * מחזירה { points, streak, lines } כש-lines הוא פירוק הנקודות להצגה.
 */
export function scoreKick({ outcome, point, power, streakBefore }) {
  if (outcome !== OUTCOME.goal) return { points: 0, streak: 0, lines: [] };
  const streak = streakBefore + 1;
  const lines = [{ key: "goal", points: POINTS.goal }];
  const zone = zoneBonus(point);
  if (zone.type) lines.push({ key: zone.type, points: zone.points });
  const sb = streakBonus(streak);
  if (sb > 0) lines.push({ key: "streak", points: sb });
  return { points: lines.reduce((sum, l) => sum + l.points, 0), streak, lines };
}

/** מצב סבב חדש. */
export function newRound() {
  return { kick: 0, score: 0, streak: 0, bestStreak: 0, goals: 0, onTarget: 0, sides: [] };
}

/** מצב הסבב אחרי בעיטה. לא משנה את המצב הקודם. */
export function applyKick(round, { outcome, point, points, streak }) {
  const onFrame = outcome === OUTCOME.goal || outcome === OUTCOME.save || outcome === OUTCOME.post;
  return {
    kick: round.kick + 1,
    score: round.score + points,
    streak,
    bestStreak: Math.max(round.bestStreak, streak),
    goals: round.goals + (outcome === OUTCOME.goal ? 1 : 0),
    onTarget: round.onTarget + (onFrame ? 1 : 0),
    sides: [...round.sides, sideOf(point.x)],
  };
}

export const isRoundOver = (round) => round.kick >= KICKS_PER_ROUND;

/** סטטיסטיקות לסיכום. */
export function roundStats(round, durationMs) {
  return {
    score: round.score,
    goals: round.goals,
    kicks: KICKS_PER_ROUND,
    shotsOnTarget: round.onTarget,
    accuracy: Math.round((round.onTarget / KICKS_PER_ROUND) * 100),
    bestStreak: round.bestStreak,
    durationSec: Math.min(1800, Math.max(0, Math.round(durationMs / 1000))),
  };
}
