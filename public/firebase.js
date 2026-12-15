// כל פעולות הרשת של המשחק: התחברות אנונימית, תפיסת כינוי, שמירת תוצאה ולוח מובילים.
// כל פונקציה מחזירה תוצאה מפורשת ({ ok: true, ... } או { ok: false, code }) ולא זורקת שגיאה לממשק.
import { firebaseConfig } from "./firebase-config.js";

const SDK = "https://www.gstatic.com/firebasejs/13.5.1";

const AUTH_TIMEOUT_MS = 10_000;
const READ_TIMEOUT_MS = 10_000;
const SAVE_TIMEOUT_MS = 15_000;
const SAVE_RETRY_WAITS_MS = [1000, 2000, 4000]; // אחרי הניסיון הראשון: עוד 3 ניסיונות

let fb = null;   // מודולי ה-SDK והמופעים, אחרי טעינה מוצלחת
let uid = null;

const isConfigured = () =>
  Boolean(firebaseConfig?.apiKey && firebaseConfig?.projectId && !firebaseConfig.apiKey.startsWith("REPLACE"));

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "timeout" })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** מפתח הכינוי במאגר: בלי רווחים בקצוות ובאותיות קטנות (באנגלית). */
export const nicknameKey = (nickname) => nickname.trim().toLowerCase();

export const currentUid = () => uid;
export const isOnline = () => uid !== null;

/** טוען את ה-SDK ומתחבר אנונימית. נקרא בטעינת האתר. */
export async function connect() {
  if (uid) return { ok: true, uid };
  if (!isConfigured()) return { ok: false, code: "not-configured" };
  try {
    if (!fb) {
      const [appMod, authMod, storeMod] = await withTimeout(
        Promise.all([
          import(`${SDK}/firebase-app.js`),
          import(`${SDK}/firebase-auth.js`),
          import(`${SDK}/firebase-firestore.js`),
        ]),
        AUTH_TIMEOUT_MS
      );
      const app = appMod.initializeApp(firebaseConfig);
      fb = { ...authMod, ...storeMod, auth: authMod.getAuth(app), db: storeMod.getFirestore(app) };
    }
    const cred = await withTimeout(fb.signInAnonymously(fb.auth), AUTH_TIMEOUT_MS);
    uid = cred.user.uid;
    return { ok: true, uid };
  } catch (error) {
    return { ok: false, code: error.code ?? "network" };
  }
}

/**
 * תופס כינוי לשחקן הנוכחי. אם הכינוי כבר שלו, ממשיכים.
 * מחזיר { ok: true } או { ok: false, code: "taken" | "offline" | "network" }.
 */
export async function claimNickname(nickname) {
  if (!uid) return { ok: false, code: "offline" };
  const ref = fb.doc(fb.db, "nicknames", nicknameKey(nickname));
  try {
    const result = await withTimeout(
      fb.runTransaction(fb.db, async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists()) return snap.data().uid === uid ? "mine" : "taken";
        tx.set(ref, { uid, nickname: nickname.trim(), createdAt: fb.serverTimestamp() });
        return "claimed";
      }),
      READ_TIMEOUT_MS
    );
    return result === "taken" ? { ok: false, code: "taken" } : { ok: true };
  } catch (error) {
    // אם מישהו תפס את הכינוי ממש באותו רגע, הכללים דוחים את היצירה
    if (error.code === "permission-denied") return { ok: false, code: "taken" };
    return { ok: false, code: error.code ?? "network" };
  }
}

/**
 * שומר תוצאה של סבב אחד. מזהה המסמך uid_matchId מונע כפילות.
 * onAttempt(n, total) נקרא לפני כל ניסיון, כדי שהממשק יציג "מנסה שוב".
 * "נשמר" מוחזר רק אחרי שהשרת אישר.
 */
export async function saveScore({ matchId, nickname, stats }, onAttempt = () => {}) {
  if (!uid) return { ok: false, code: "offline" };
  const ref = fb.doc(fb.db, "scores", `${uid}_${matchId}`);
  const data = {
    uid,
    matchId,
    nickname: nickname.trim(),
    score: stats.score,
    goals: stats.goals,
    kicks: stats.kicks,
    shotsOnTarget: stats.shotsOnTarget,
    bestStreak: stats.bestStreak,
    durationSec: stats.durationSec,
    createdAt: fb.serverTimestamp(),
  };
  const total = SAVE_RETRY_WAITS_MS.length + 1;
  let lastCode = "network";
  for (let attempt = 1; attempt <= total; attempt++) {
    onAttempt(attempt, total);
    try {
      await withTimeout(fb.setDoc(ref, data), SAVE_TIMEOUT_MS);
      return { ok: true };
    } catch (error) {
      lastCode = error.code ?? "network";
      // ניסיון קודם אולי הגיע לשרת: אם המסמך קיים, התוצאה כבר שמורה
      // (כבר בניסיון הראשון: הסבב נשמר קודם. בניסיון מאוחר יותר: הניסיון הקודם שלנו הצליח)
      if (await alreadySaved(ref)) return { ok: true, already: attempt === 1 };
      if (lastCode === "permission-denied") return { ok: false, code: lastCode };
    }
    if (attempt < total) await wait(SAVE_RETRY_WAITS_MS[attempt - 1]);
  }
  return { ok: false, code: lastCode };
}

async function alreadySaved(ref) {
  try {
    const snap = await withTimeout(fb.getDocFromServer(ref), READ_TIMEOUT_MS);
    return snap.exists();
  } catch {
    return false;
  }
}

/** 10 התוצאות הגבוהות. מחזיר { ok: true, rows } או { ok: false, code }. */
export async function loadLeaderboard() {
  if (!uid) return { ok: false, code: "offline" };
  try {
    const q = fb.query(fb.collection(fb.db, "scores"), fb.orderBy("score", "desc"), fb.limit(10));
    const snap = await withTimeout(fb.getDocsFromServer(q), READ_TIMEOUT_MS);
    const rows = snap.docs.map((d) => {
      const x = d.data();
      return {
        nickname: x.nickname,
        score: x.score,
        goals: x.goals,
        bestStreak: x.bestStreak,
        date: x.createdAt?.toDate?.() ?? null,
        mine: x.uid === uid,
      };
    });
    return { ok: true, rows };
  } catch (error) {
    return { ok: false, code: error.code ?? "network" };
  }
}
