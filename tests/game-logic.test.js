// בדיקות ללוגיקת המשחק. הרצה: node tests/game-logic.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "../public/game-logic.js";

const seq = (...values) => { let i = 0; return () => values[i++ % values.length]; };
const standStill = { side: "center", key: "center", target: L.KEEPER.home, reactionMs: 10_000 };

test("עוצמה: גבול 15%", () => {
  assert.equal(L.isWeak(0.1499), true);
  assert.equal(L.isWeak(0.15), false);
  assert.equal(L.powerFromDrag(30, 40, 100), 0.5);
  assert.equal(L.powerFromDrag(300, 400, 100), 1);
  assert.equal(L.powerFromDrag(1, 1, 0), 0);
});

test("זמן מעוף: 750 עד 420, ליניארי", () => {
  assert.equal(L.flightTime(0.15), 750);
  assert.equal(L.flightTime(1), 420);
  assert.equal(L.flightTime(0), 750);
  assert.ok(Math.abs(L.flightTime(0.575) - 585) < 1e-9);
});

test("עמוד: בדיוק 0.04 מהעמוד ומהמשקוף", () => {
  assert.equal(L.hitsFrame({ x: 1.04, y: 0.5 }), true);
  assert.equal(L.hitsFrame({ x: -0.96, y: 0.5 }), true);
  assert.equal(L.hitsFrame({ x: 0, y: 0.96 }), true);
  assert.equal(L.hitsFrame({ x: 0, y: 1.04 }), true);
  assert.equal(L.hitsFrame({ x: 0.95, y: 0.5 }), false);
  assert.equal(L.hitsFrame({ x: 1.05, y: 0.5 }), false);
});

test("סדר התוצאות: חלש, עמוד, החטאה, הצלה, גול", () => {
  assert.equal(L.resolveKick({ target: { x: 0.9, y: 0.9 }, power: 0.1, dive: standStill }).outcome, "weak");
  assert.equal(L.resolveKick({ target: { x: 1.0, y: 0.5 }, power: 0.7, dive: standStill }).outcome, "post");
  assert.equal(L.resolveKick({ target: { x: 1.2, y: 0.5 }, power: 0.7, dive: standStill }).outcome, "miss");
  assert.equal(L.resolveKick({ target: { x: 0, y: 1.2 }, power: 0.7, dive: standStill }).outcome, "miss");
  assert.equal(L.resolveKick({ target: { x: 0.1, y: 0.45 }, power: 0.7, dive: standStill }).outcome, "save");
  assert.equal(L.resolveKick({ target: { x: -0.88, y: 0.85 }, power: 0.7, dive: standStill }).outcome, "goal");
});

test("נקודת שחרור מוגבלת ל-±1.3 ול-1.25", () => {
  assert.deepEqual(L.clampTarget({ x: 5, y: 9 }), { x: 1.3, y: 1.25 });
  assert.deepEqual(L.clampTarget({ x: -5, y: -1 }), { x: -1.3, y: 0 });
});

test("השוער נע מהעמידה ליעד רק אחרי זמן התגובה", () => {
  const dive = { target: { x: -0.72, y: 0.22 }, reactionMs: 300 };
  assert.deepEqual(L.keeperPositionAt(dive, 100), { x: 0, y: 0.42, progress: 0 });
  const end = L.keeperPositionAt(dive, 300 + L.KEEPER.diveMs + 50);
  assert.equal(end.x, -0.72);
  assert.equal(end.progress, 1);
  // בבעיטות המאוחרות, צלילה לצד הנכון יכולה להציל גם פינה עליונה בבעיטה חזקה
  const late = L.chooseDive(9, [], seq(0.99, 0.5, 0.9)); // בלי ניחוש, שמאל-גבוה
  assert.equal(late.key, "left-high");
  assert.equal(L.resolveKick({ target: { x: -0.9, y: 0.9 }, power: 0.8, dive: late }).outcome, "save");
  // בבעיטה הראשונה השוער איטי, ואותה בעיטה היא גול
  const early = L.chooseDive(1, [], seq(0.99, 0.5, 0.9));
  assert.equal(L.resolveKick({ target: { x: -0.9, y: 0.9 }, power: 0.8, dive: early }).outcome, "goal");
  // השוער שצלל שמאלה מציל בעיטה שמאלה ולא בעיטה ימינה
  const r = L.resolveKick({ target: { x: -0.6, y: 0.3 }, power: 0.3, dive });
  assert.equal(r.outcome, "save");
  assert.equal(L.resolveKick({ target: { x: 0.6, y: 0.3 }, power: 0.3, dive }).outcome, "goal");
});

test("פרופיל השוער לפי מספר בעיטה", () => {
  assert.equal(L.keeperProfile(1).reactionMs, 420);
  // לפי Bar-Eli (2007) שוערים כמעט תמיד צוללים לצד
  assert.equal(L.keeperProfile(3).weights.center, 0.2);
  assert.equal(L.keeperProfile(2).anticipation, 0.3);
  assert.equal(L.keeperProfile(6).anticipation, 0.4);
  assert.equal(L.keeperProfile(9).anticipation, 0.5);
  assert.equal(L.keeperProfile(4).reactionMs, 300);
  assert.equal(L.keeperProfile(7).weights.left, 0.43);
  assert.equal(L.keeperProfile(8).reactionMs, 210);
  assert.equal(L.keeperProfile(10).habitReader, true);
});

test("בחירת צד לפי משקלים", () => {
  // הערך הראשון (0.99) אומר "בלי ניחוש מוקדם"
  assert.equal(L.chooseDive(1, [], seq(0.99, 0.19)).side, "center");
  assert.equal(L.chooseDive(1, [], seq(0.99, 0.2, 0.1)).side, "left");
  assert.equal(L.chooseDive(1, [], seq(0.99, 0.8, 0.9)).key, "right-high");
  assert.equal(L.chooseDive(5, [], seq(0.99, 0.13)).side, "center");
  assert.equal(L.chooseDive(5, [], seq(0.99, 0.14, 0.1)).key, "left-low");
  // גובה: 65% נמוך
  assert.equal(L.chooseDive(5, [], seq(0.99, 0.5, 0.64)).key, "left-low");
  assert.equal(L.chooseDive(5, [], seq(0.99, 0.5, 0.65)).key, "left-high");
});

test("ניחוש מוקדם: צד אקראי, זמן תגובה קצר", () => {
  // בבעיטה 1 הסיכוי 30%: 0.29 מנחש, 0.3 לא
  const g = L.chooseDive(1, [], seq(0.29, 0.5)); // 0.5 → ימין
  assert.equal(g.guessed, true);
  assert.equal(g.key, "right-guess");
  assert.equal(g.reactionMs, L.KEEPER.anticipationMs);
  assert.equal(L.chooseDive(1, [], seq(0.3, 0.39)).guessed, false);
  assert.equal(L.chooseDive(1, [], seq(0.1, 0.49)).side, "left");
  // ניחוש נכון מציל נמוך ובאמצע הגובה, אבל הפינה העליונה נשארת פתוחה (כמו במחקרים)
  assert.equal(L.resolveKick({ target: { x: 0.92, y: 0.1 }, power: 1, dive: g }).outcome, "save");
  assert.equal(L.resolveKick({ target: { x: 0.85, y: 0.6 }, power: 1, dive: g }).outcome, "save");
  assert.equal(L.resolveKick({ target: { x: 0.9, y: 0.88 }, power: 1, dive: g }).outcome, "goal");
  // ניחוש לצד הלא נכון משאיר את השער פתוח
  assert.equal(L.resolveKick({ target: { x: -0.92, y: 0.9 }, power: 1, dive: g }).outcome, "goal");
  // ובמרכז השער הוא לא עוצר
  assert.equal(L.resolveKick({ target: { x: 0, y: 0.5 }, power: 1, dive: g }).outcome, "goal");
});

test("קורא הרגלים בבעיטות 8–10: 2 מ-3 לאותו צד → 70%", () => {
  assert.equal(L.habitSide(["right", "left", "right"]), "right");
  // רק 3 האחרונות נספרות: ימין, מרכז, שמאל
  assert.equal(L.habitSide(["left", "left", "right", "center", "left"]), null);
  assert.equal(L.habitSide(["center", "center", "left"]), null);
  // r=0.69 < 0.7 → הצד הנפוץ
  assert.equal(L.chooseDive(8, ["left", "left", "center"], seq(0.69, 0.2)).side, "left");
  // r=0.7 → חוזר למשקלים הרגילים (בלי ניחוש, 0.1 → מרכז)
  assert.equal(L.chooseDive(8, ["left", "left", "center"], seq(0.7, 0.99, 0.1)).side, "center");
  // בבעיטה 7 אין קורא הרגלים
  assert.equal(L.chooseDive(7, ["left", "left", "left"], seq(0.99, 0.1)).side, "center");
});

test("בונוס מיקום: פינה, קצה, או בלי", () => {
  assert.equal(L.zoneBonus({ x: 0.85, y: 0.8 }).points, 30);
  assert.equal(L.zoneBonus({ x: -0.8, y: 0.25 }).points, 30);
  assert.equal(L.zoneBonus({ x: 0.85, y: 0.5 }).points, 15);
  assert.equal(L.zoneBonus({ x: 0, y: 0.75 }).points, 15);
  assert.equal(L.zoneBonus({ x: 0, y: 0.2 }).points, 0);
  assert.equal(L.zoneBonus({ x: 0.5, y: 0.5 }).points, 0);
});

test("ניקוד בעיטה: גול 100, בונוסים רק בגול", () => {
  const s = L.scoreKick({ outcome: "goal", point: { x: 0.9, y: 0.9 }, power: 0.7, streakBefore: 0 });
  assert.equal(s.points, 130);
  assert.deepEqual(s.lines.map((l) => l.key), ["goal", "corner"]);
  const save = L.scoreKick({ outcome: "save", point: { x: 0.9, y: 0.9 }, power: 0.7, streakBefore: 5 });
  assert.deepEqual(save, { points: 0, streak: 0, lines: [] });
});

test("רצף של 4 גולים נותן בונוסים 0, 0, 10, 20", () => {
  const bonuses = [0, 1, 2, 3].map((before) => {
    const s = L.scoreKick({ outcome: "goal", point: { x: 0, y: 0.5 }, power: 0.5, streakBefore: before });
    return s.points - 100;
  });
  assert.deepEqual(bonuses, [0, 0, 10, 20]);
  assert.equal(L.streakBonus(10), 30);
});

test("סבב מושלם = 1510", () => {
  let round = L.newRound();
  for (let i = 0; i < L.KICKS_PER_ROUND; i++) {
    const point = { x: 0.9, y: 0.9 };
    const s = L.scoreKick({ outcome: "goal", point, power: 0.8, streakBefore: round.streak });
    round = L.applyKick(round, { outcome: "goal", point, ...s });
  }
  assert.equal(round.score, L.MAX_SCORE);
  assert.equal(L.isRoundOver(round), true);
  const stats = L.roundStats(round, 61_400);
  assert.deepEqual(stats, { score: 1510, goals: 10, kicks: 10, shotsOnTarget: 10, accuracy: 100, bestStreak: 10, durationSec: 61 });
});

test("סטטיסטיקות: מסגרת כוללת גול, הצלה ועמוד; רצף מתאפס", () => {
  let round = L.newRound();
  const kicks = ["goal", "goal", "save", "post", "miss", "weak", "goal"];
  for (const outcome of kicks) {
    const point = { x: 0, y: 0.5 };
    const s = L.scoreKick({ outcome, point, power: 0.5, streakBefore: round.streak });
    round = L.applyKick(round, { outcome, point, ...s });
  }
  assert.equal(round.goals, 3);
  assert.equal(round.onTarget, 5);
  assert.equal(round.bestStreak, 2);
  assert.equal(round.streak, 1);
  assert.equal(round.score, 300);
  assert.equal(L.isRoundOver(round), false);
  assert.equal(L.roundStats(round, 0).accuracy, 50);
});
