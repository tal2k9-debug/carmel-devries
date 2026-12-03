/* Carmel De-vries Admin - Google Sheets + Sign-in version */
const CLIENT_ID = '564598491904-8afmllpcgue97fd0hrht9ejkjut70m6f.apps.googleusercontent.com';
const SHEET_ID = '1NOdPG_jdhVfD_Du24E6i3fWTOjPSqfoarJ1tkq6OIRk';
const SCOPES = 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile';
const ALLOWLIST = ['tal2k9@gmail.com', 'kerencarmel8@gmail.com'];
const CACHE_KEY = 'carmel_cache_v2';
const PRICING_KEY = 'carmel_pricing_v1';
// כתובת המוח החכם (פרויקט Vercel נפרד). מתעדכן אחרי פריסה.
const AGENT_URL = 'https://carmel-agent.vercel.app';
// כניסה ישירה = הולכים לגוגל וחוזרים באותה לשונית, בלי חלון קופץ (ראו "כניסה ישירה" למטה).
// תלויה בכך שהכתובת REDIRECT_URI רשומה ב-Google Cloud → Google Auth Platform → Clients →
// "Carmel Admin Web" → Authorized redirect URIs (נרשמה 18.11.2026). אם הכתובת תוסר משם — להחזיר ל-false.
const DIRECT_LOGIN_ENABLED = true;
const REDIRECT_URI = 'https://carmeldevries.co.il/admin/';
const STATUSES = [
  {id:'new', label:'חדש', color:'new'},
  {id:'confirmed', label:'מאושר', color:'confirmed'},
  {id:'baking', label:'באפייה', color:'baking'},
  {id:'ready', label:'מוכן', color:'ready'},
  {id:'delivered', label:'נמסר', color:'delivered'}
];
// Default products — used to seed the Products sheet on first load if it's empty.
// After seeding, the sheet is the source of truth.
const PRODUCTS_SEED = [
  {id:'maroc',  name:'עוגיות מכונה מרוקאיות', desc:'עוגיות נוסטלגיות פריכות ומוארכות בשילוב קוקוס ושומשום.', price:55, unit:'מארז של כ-30 יח׳', qty:10, kosher:'פרווה', img:'images/maroc.jpg',     published:1, sortOrder:10,  minOrder:0,  minNote:'', flavors:''},
  {id:'choco',  name:'כדורי שוקולד',           desc:'כדורים עשירים בכל טוב, מצופים לבחירה.',                  price:4,  unit:'ליחידה',           qty:80, kosher:'פרווה', img:'images/chocoballs.jpg',published:1, sortOrder:20,  minOrder:0,  minNote:'', flavors:'קוקוס|סוכריות'},
  {id:'rolled', name:'מגולגלות במילויים',      desc:'בצק עדין וניחוח במילוי עשיר וטעים, 3 טעמים לבחירה.',     price:75, unit:'מארז של כ-12 יח׳', qty:6,  kosher:'פרווה', img:'images/rolled.jpg',    published:1, sortOrder:30,  minOrder:0,  minNote:'', flavors:'פיסטוק|קינדר|נוטלה'},
  {id:'tahini', name:'עוגיות טחינה קלאסיות',   desc:'מרקם נימוח שנמס בפה.',                                   price:55, unit:'מארז של כ-30 יח׳', qty:10, kosher:'פרווה', img:'images/tahini.jpg',    published:1, sortOrder:40,  minOrder:0,  minNote:'', flavors:''},
  {id:'almond', name:'עוגיות חמאה שקדים',      desc:'עוגיות פריכות על בסיס שקדים וחמאה.',                     price:35, unit:'מארז של כ-11 יח׳', qty:8,  kosher:'חלבי',  img:'images/almond.jpg',    published:1, sortOrder:50,  minOrder:0,  minNote:'', flavors:''},
  {id:'yoyo',   name:'עוגיות יויו',             desc:'עוגיות טבולות בסירופ מתוק עטופות בקוקוס.',               price:4,  unit:'ליחידה',           qty:60, kosher:'פרווה', img:'images/yoyo.jpg',      published:1, sortOrder:60,  minOrder:30, minNote:'* מינימום להזמנה כ-30 יח׳', flavors:''}
];

let tokenClient, accessToken=null, user=null, _tokenRefreshResolve=null;
let db = {customers:[], orders:[], expenses:[], recipes:[], products:[], settings:{}, waitlist:[]};
let calCursor = new Date();
let editingCustId=null, editingExpId=null, editingProdId=null;
let pendingWrites = []; // queue for offline

/* ============ GOOGLE SIGN-IN (Single-button OAuth flow) ============ */
window.addEventListener('load', initApp);

async function initApp() {
  // חזרה מכניסה ישירה? קוראים את האישור מהכתובת (ומוחקים אותו ממנה) לפני כל דבר אחר.
  const directRet = DIRECT_LOGIN_ENABLED ? readDirectLoginReturn() : null;

  let tries = 0;
  while (!window.google && tries < 50) { await sleep(100); tries++; }
  // בלי ספריית גוגל אין חלון קופץ — אבל כניסה ישירה לא צריכה אותה, אז לא עוצרים אם היא זמינה.
  if (!window.google && !DIRECT_LOGIN_ENABLED) { showLoginError('שגיאה בטעינת Google'); return; }

  if (window.google) {
    console.log('[Carmel] google loaded');
    // Initialize OAuth2 token client (gives us access_token directly)
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPES,
      callback: handleToken,
      error_callback: (err) => { console.error('[Carmel] oauth error', err); if (_tokenRefreshResolve) { const r=_tokenRefreshResolve; _tokenRefreshResolve=null; r(false); return; } showLoginError(popupErrorText(err)); }
    });
  } else {
    console.warn('[Carmel] google library not loaded — direct login only');
  }

  const mode = loginMode();

  // Render a simple "Sign in with Google" button that triggers OAuth popup directly
  const btnEl = document.getElementById('g-signin-btn');
  btnEl.innerHTML = '<button id="myGoogleBtn" style="background:#4285F4;color:#fff;padding:14px 28px;border:none;border-radius:10px;font-size:16px;font-weight:600;cursor:pointer;font-family:inherit;display:inline-flex;align-items:center;gap:10px;box-shadow:0 4px 12px rgba(66,133,244,.3)"><svg width="20" height="20" viewBox="0 0 18 18"><path fill="#fff" d="M9 3.48c1.69 0 2.84.73 3.49 1.34l2.55-2.49C13.46.89 11.43 0 9 0 5.48 0 2.44 2.02.96 4.96l2.91 2.26C4.6 5.05 6.62 3.48 9 3.48z" opacity=".9"/><path fill="#fff" d="M17.64 9.2c0-.74-.06-1.28-.19-1.84H9v3.34h4.96c-.1.83-.64 2.08-1.84 2.92l2.84 2.2c1.7-1.57 2.68-3.88 2.68-6.62z" opacity=".7"/><path fill="#fff" d="M3.88 10.78A5.54 5.54 0 0 1 3.58 9c0-.62.11-1.22.29-1.78L.96 4.96A9.008 9.008 0 0 0 0 9c0 1.45.35 2.82.96 4.04l2.92-2.26z" opacity=".5"/><path fill="#fff" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.84-2.2c-.76.53-1.78.9-3.12.9-2.38 0-4.4-1.57-5.12-3.74L.97 13.04C2.45 15.98 5.48 18 9 18z" opacity=".8"/></svg>כניסה באמצעות Google</button>';
  document.getElementById('myGoogleBtn').onclick = () => startLogin(mode);

  // קישור "כניסה בדרך אחרת" — מפעיל את הדרך השנייה (ישירה ↔ חלון קופץ). מוצג רק כשכניסה ישירה זמינה.
  const altEl = document.getElementById('login-alt');
  if (altEl && DIRECT_LOGIN_ENABLED) {
    altEl.style.display = 'block';
    const a = altEl.querySelector('a');
    if (a) a.onclick = (e) => { e.preventDefault(); startLogin(mode === 'direct' ? 'popup' : 'direct'); };
  }

  loadCache();

  // חזרנו מגוגל בכניסה ישירה — משלימים את הכניסה. אם נכשלה, נשארים במסך הכניסה עם הודעה.
  if (directRet) {
    if (await finishDirectLogin(directRet)) return;
  }

  // Restore session if token still valid
  let saved = null;
  try { saved = localStorage.getItem('carmel_user'); } catch(e){}
  if (saved) {
    try {
      const su = JSON.parse(saved);
      if (su.expiry && su.expiry > Date.now()) {
        user = su;
        accessToken = su.token;
        showApp();
        return;
      }
    } catch(e){}
  }
}

/* ============ כניסה ישירה (בלי חלון קופץ) ============
   בטלפון, חלון הכניסה הקופץ של גוגל לפעמים לא מחזיר את האישור לדף (18.11.2026: גוגל אישר את קרן
   שלוש פעמים והדף לא קיבל כלום). בכניסה ישירה הכול קורה באותה לשונית: הולכים לגוגל וחוזרים לכאן,
   והאישור מגיע בכתובת הדף (אחרי #). אין חלון שני — אז אין מה שיתנתק בדרך. */

// באיזו דרך הכפתור הראשי נכנס: מה שהצליח בפעם הקודמת במכשיר הזה; אחרת — טלפון: ישירה, מחשב: חלון קופץ.
function loginMode() {
  if (!DIRECT_LOGIN_ENABLED) return 'popup';
  let saved = null;
  try { saved = localStorage.getItem('carmel_login_mode'); } catch(e){}
  if (saved === 'direct' || saved === 'popup') return saved;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ? 'direct' : 'popup';
}

function startLogin(mode) {
  console.log('[Carmel] sign-in clicked', mode);
  hideLoginError();
  if (mode === 'direct' && DIRECT_LOGIN_ENABLED) { startDirectLogin(); return; }
  if (!tokenClient) {
    if (DIRECT_LOGIN_ENABLED) { startDirectLogin(); return; }
    showLoginError('Google עדיין נטען — נסו שוב בעוד רגע.');
    return;
  }
  try {
    tokenClient.requestAccessToken({prompt:'consent'});
  } catch(e) {
    console.error('[Carmel] requestAccessToken threw', e);
    showLoginError('שגיאה: ' + e.message);
  }
}

/* ---- הרשאת הגיליונות ----
   במסך ההסכמה של גוגל ההרשאה לגיליונות היא תיבת סימון. מי שממשיך בלי לסמן אותה מקבל אישור תקין
   שמזהה אותו — אבל גוגל דוחה כל קריאה לגיליון ב-403. לכן בודקים את רשימת ההרשאות שבאישור. */
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const NO_SHEETS_MSG = 'הכניסה הצליחה, אבל בלי הרשאה לגיליון. לחצי שוב על כניסה, ובמסך של Google סמני את התיבה של Google Sheets (או "בחר הכל") לפני "המשך".';
// רשימת הרשאות ריקה = לא ידוע (לא חוסמים על סמך ניחוש).
function hasSheetsScope(scopeStr) {
  if (!scopeStr) return true;
  return String(scopeStr).split(/\s+/).indexOf(SHEETS_SCOPE) !== -1;
}
// אחרי כניסה בלי ההרשאה — הכניסה הבאה מציגה שוב את מסך ההסכמה עם התיבות.
function setForceConsent(on) {
  try { if (on) sessionStorage.setItem('carmel_force_consent', '1'); else sessionStorage.removeItem('carmel_force_consent'); } catch(e){}
}
function forceConsent() {
  try { return sessionStorage.getItem('carmel_force_consent') === '1'; } catch(e){ return false; }
}

function randomState() {
  try {
    const a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
  } catch(e) { return Math.random().toString(36).slice(2) + Date.now().toString(36); }
}

function startDirectLogin() {
  // state = מספר אקראי שנשמר כאן ונבדק בחזרה, כדי שרק כניסה שהתחילה מהדף הזה תתקבל.
  const state = randomState();
  try { sessionStorage.setItem('carmel_oauth_state', state); } catch(e){}
  const q = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    response_type: 'token',
    scope: SCOPES,
    state: state,
    prompt: forceConsent() ? 'consent' : 'select_account',
    include_granted_scopes: 'true'
  });
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q.toString());
}

// מחזיר null אם זו טעינה רגילה; אחרת {access_token, expires_in} או {error}.
function readDirectLoginReturn() {
  const raw = (location.hash || '').replace(/^#/, '');
  if (!raw || !/(^|&)(access_token|error)=/.test(raw)) return null;
  const h = new URLSearchParams(raw);
  // מוחקים את האישור מהכתובת מיד — שלא יישאר בהיסטוריה או בצילום מסך.
  try { history.replaceState(null, '', location.pathname + location.search); } catch(e){}
  let expected = null;
  try { expected = sessionStorage.getItem('carmel_oauth_state'); sessionStorage.removeItem('carmel_oauth_state'); } catch(e){}
  if (h.get('error')) return {error: h.get('error')};
  if (!expected || h.get('state') !== expected) return {error: 'state_mismatch'};
  if (!h.get('access_token')) return {error: 'no_token'};
  return {access_token: h.get('access_token'), expires_in: Number(h.get('expires_in')) || 3600};
}

async function finishDirectLogin(ret) {
  if (ret.error) {
    showLoginError(ret.error === 'access_denied'
      ? 'הכניסה בוטלה. אפשר לנסות שוב.'
      : 'הכניסה לא הושלמה — נסו שוב. (' + ret.error + ')');
    return false;
  }
  let grantedScope = '';
  try {
    // מוודאים מול גוגל שהאישור הונפק לאפליקציה הזו ולא לאפליקציה אחרת.
    const ti = await fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(ret.access_token)).then(r => r.json());
    if (!ti || ti.aud !== CLIENT_ID) { showLoginError('הכניסה לא הושלמה — נסו שוב. (aud)'); return false; }
    grantedScope = ti.scope || '';
  } catch(e) {
    showLoginError('שגיאה באימות הכניסה: ' + e.message);
    return false;
  }
  await handleToken({access_token: ret.access_token, expires_in: ret.expires_in, scope: grantedScope}, 'direct');
  return !!user;
}

// הודעה ברורה כשחלון הכניסה הקופץ נכשל. הקוד הטכני נשאר בסוגריים — כדי שצילום מסך יספיק לאבחון.
function popupErrorText(err) {
  const t = (err && (err.type || err.message)) || 'unknown';
  let msg = t === 'popup_failed_to_open' ? 'הדפדפן חסם את חלון הכניסה של Google.'
          : t === 'popup_closed' ? 'חלון הכניסה נסגר לפני שהכניסה הושלמה.'
          : 'שגיאת הרשאות.';
  if (DIRECT_LOGIN_ENABLED) msg += ' אפשר ללחוץ למטה על "כניסה בדרך אחרת".';
  return msg + ' (' + t + ')';
}

// פרטי המשתמש מגוגל. ניסיון ראשון userinfo; אם הוא נחסם או נכשל — tokeninfo (שרת אחר של גוגל)
// שמחזיר גם את האימייל, כדי שתקלה בשרת אחד לא תחסום את הכניסה.
async function fetchGoogleProfile(token) {
  try {
    const ui = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {headers:{Authorization:'Bearer '+token}}).then(r=>r.json());
    if (ui && ui.email) return ui;
    console.warn('[Carmel] userinfo returned no email', ui && ui.error);
  } catch(e) { console.warn('[Carmel] userinfo failed, trying tokeninfo', e); }
  const ti = await fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token)).then(r=>r.json());
  if (ti && ti.aud && ti.aud !== CLIENT_ID) return {};
  return {email: ti && ti.email, name: (ti && ti.email) || '', picture: ''};
}

// כותב לזיכרון הדפדפן בלי לזרוק שגיאה. מחזיר false כשהזיכרון מלא או חסום.
function lsSet(key, val) {
  try { localStorage.setItem(key, val); return true; }
  catch(e) { console.warn('[Carmel] storage write failed:', key, e && e.name); return false; }
}

// שמירת ההתחברות בזיכרון הדפדפן היא נוחות בלבד (לא להתחבר שוב בכל רענון). אם הזיכרון מלא —
// מפנים את מטמון הנתונים (הנתונים עצמם שמורים בגיליון) ומנסים שוב; ואם גם זה לא עוזר ממשיכים
// בלי לשמור. לעולם לא חוסמים כניסה בגלל זיכרון דפדפן מלא.
function saveUserSession() {
  const val = JSON.stringify(user);
  if (lsSet('carmel_user', val)) return;
  try { localStorage.removeItem(CACHE_KEY); } catch(e){}
  if (!lsSet('carmel_user', val)) console.warn('[Carmel] session not persisted (storage full)');
}

async function handleToken(resp, via) {
  console.log('[Carmel] token resp', resp && resp.error ? resp : '(ok)');
  if (resp.error) {
    if (_tokenRefreshResolve) { const r=_tokenRefreshResolve; _tokenRefreshResolve=null; r(false); return; }
    showLoginError('שגיאה: ' + resp.error + ' - ' + (resp.error_description||''));
    return;
  }
  // כניסה שהצליחה אבל בלי תיבת הסימון של הגיליונות: בלי העצירה הזו נכנסים לדשבורד וכל סנכרון נכשל ב-403 (03.12.2026).
  if (!hasSheetsScope(resp.scope)) {
    console.warn('[Carmel] token without sheets scope');
    setForceConsent(true);
    if (_tokenRefreshResolve) { const r=_tokenRefreshResolve; _tokenRefreshResolve=null; r(false); setTimeout(setSyncNoAccess, 0); return; }
    if (_appShown) { setSyncNoAccess(); return; }
    showLoginError(NO_SHEETS_MSG);
    return;
  }
  setForceConsent(false);
  accessToken = resp.access_token;
  // Fetch user info using the token
  try {
    const ui = await fetchGoogleProfile(accessToken);
    console.log('[Carmel] userinfo', ui && ui.email);
    if (!ALLOWLIST.includes((ui.email||'').toLowerCase())) {
      showLoginError(`האימייל ${ui.email} לא מורשה. רק טל וקרן יכולים להיכנס.`);
      accessToken = null;
      return;
    }
    user = {email: ui.email, name: ui.name, picture: ui.picture, token: accessToken, expiry: Date.now() + (resp.expires_in*1000) - 60000};
    saveUserSession();
    lsSet('carmel_login_mode', via === 'direct' ? 'direct' : 'popup'); // הדרך שהצליחה — תהיה ברירת המחדל במכשיר הזה
    if (typeof gapi !== 'undefined' && gapi.client) { try { gapi.client.setToken({access_token: accessToken}); } catch(e){} }
    // Silent refresh path: token renewed mid-session — resolve and skip re-rendering the app.
    if (_tokenRefreshResolve) { const r=_tokenRefreshResolve; _tokenRefreshResolve=null; r(true); return; }
    // אישור שהגיע באיחור (אחרי שכבר הפסקנו לחכות לו): הדשבורד כבר פתוח — רק מעדכנים את האישור, לא בונים הכול מחדש.
    if (_appShown) return;
    showApp();
  } catch(e) {
    console.error('[Carmel] userinfo failed', e);
    if (_tokenRefreshResolve) { const r=_tokenRefreshResolve; _tokenRefreshResolve=null; r(false); return; }
    showLoginError('שגיאה בטעינת פרופיל: ' + e.message);
  }
}

// Ensure a valid access token before a write. If expired, silently refresh
// (no popup while the Google session is alive). Resolves false if it can't —
// callers then alert the user to re-login, so a click is never lost silently.
let _tokenRefreshPromise = null, _appShown = false;
function ensureToken() {
  if (accessToken && user && user.expiry && user.expiry > Date.now() + 10000) return Promise.resolve(true);
  // שתי פעולות שמבקשות חידוש באותו רגע מחכות לאותה תשובה (קודם השנייה דרסה את הראשונה והיא נכשלה סתם).
  if (_tokenRefreshPromise) return _tokenRefreshPromise;
  const p = new Promise((resolve) => {
    _tokenRefreshResolve = resolve;
    try { tokenClient.requestAccessToken({ prompt: '' }); }
    catch (e) { _tokenRefreshResolve = null; resolve(false); return; }
    setTimeout(() => { if (_tokenRefreshResolve === resolve) { _tokenRefreshResolve = null; resolve(false); } }, 8000);
  });
  _tokenRefreshPromise = p;
  p.then(() => { if (_tokenRefreshPromise === p) _tokenRefreshPromise = null; });
  return p;
}

function signOut() {
  localStorage.removeItem('carmel_user');
  if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
  if (accessToken && window.google && google.accounts && google.accounts.oauth2) google.accounts.oauth2.revoke(accessToken, ()=>{});
  user = null; accessToken = null;
  location.reload();
}

async function showApp() {
  document.getElementById('login').style.display = 'none';
  document.getElementById('app').style.display = 'block';
  document.getElementById('userEmail').textContent = user.email;
  _appShown = true;
  bindUI();
  setSync('syncing', 'מסנכרן...');
  try {
    await loadGapi();
    await ensureTabs();
    await ensureProductColumns();
    await ensureCustomerColumns();
    await syncAll();
    setSync('ok', 'מסונכרן');
  } catch (e) {
    console.error('Sync error', e);
    // התחברות שפגה מקבלת כפתור התחברות (נקבע ב-syncAll) — לא דורסים אותו ב"אופליין".
    if (syncErrCode(e) === 403) setSyncNoAccess();   // גם כשה-403 הגיע עוד לפני הסנכרון (בדיקת הלשוניות)
    else if (!((e && e.message === 'token_expired') || syncErrCode(e) === 401)) setSync('err', 'אופליין - נטען מהמטמון');
    renderAll();
  }
}

function showLoginError(msg) {
  const el = document.getElementById('login-err');
  el.textContent = msg;
  el.style.display = 'block';
}
function hideLoginError() {
  const el = document.getElementById('login-err');
  if (el) { el.textContent = ''; el.style.display = 'none'; }
}

function parseJwt(t) {
  try { return JSON.parse(atob(t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))); }
  catch(e){ return null; }
}

/* ============ GAPI CLIENT ============ */
async function loadGapi() {
  return new Promise((res,rej)=>{
    gapi.load('client', async ()=>{
      try {
        await gapi.client.init({discoveryDocs:['https://sheets.googleapis.com/$discovery/rest?version=v4']});
        gapi.client.setToken({access_token: accessToken});
        res();
      } catch(e){ rej(e); }
    });
  });
}

async function ensureTabs() {
  try {
    const meta = await gapi.client.sheets.spreadsheets.get({spreadsheetId: SHEET_ID});
    const existing = meta.result.sheets.map(s=>s.properties.title);
    const toAdd = [];
    if (!existing.includes('Expenses')) toAdd.push({addSheet:{properties:{title:'Expenses'}}});
    if (!existing.includes('Recipes'))  toAdd.push({addSheet:{properties:{title:'Recipes'}}});
    if (!existing.includes('Products')) toAdd.push({addSheet:{properties:{title:'Products'}}});
    if (!existing.includes('Settings')) toAdd.push({addSheet:{properties:{title:'Settings'}}});
    if (toAdd.length){
      await gapi.client.sheets.spreadsheets.batchUpdate({spreadsheetId:SHEET_ID, resource:{requests:toAdd}});
    }
    if (!existing.includes('Expenses')) {
      await gapi.client.sheets.spreadsheets.values.update({
        spreadsheetId: SHEET_ID, range: 'Expenses!A1:F1', valueInputOption: 'RAW',
        resource: {values:[['id','date','category','description','amount','vendor']]}
      });
    }
    if (!existing.includes('Recipes')) {
      await gapi.client.sheets.spreadsheets.values.update({
        spreadsheetId: SHEET_ID, range: 'Recipes!A1:H1', valueInputOption: 'RAW',
        resource: {values:[['id','name','yield','hours','rate','over','mult','ingredients_json']]}
      });
    }
    if (!existing.includes('Products')) {
      // Header + seed initial 6 products so the site keeps working immediately
      const header = ['id','name','desc','price','unit','qty','kosher','img','published','sortOrder','minOrder','minNote','flavors','updatedAt','salePrice'];
      const rows = [header, ...PRODUCTS_SEED.map(p => prodToRow(Object.assign({updatedAt:new Date().toISOString()}, p)))];
      await gapi.client.sheets.spreadsheets.values.update({
        spreadsheetId: SHEET_ID, range: 'Products!A1:O' + rows.length, valueInputOption: 'RAW',
        resource: {values: rows}
      });
    }
    if (!existing.includes('Settings')) {
      // Seed "always open, 2 days lead" so the public site behaves exactly as before.
      await writeSettings(DEFAULT_SETTINGS);
    }
  } catch(e){ console.warn('ensureTabs', e); }
}

// מוסיף עמודות מוצר חדשות לגיליון *קיים* בלי לגעת בנתונים (יצירה בלבד).
// כך "מחיר מבצע" (salePrice, עמודה O) נוצר אוטומטית בפעם הראשונה שהדשבורד נטען —
// קרן לא צריכה להוסיף עמודה ידנית, והאתר/הבוט יכולים לקרוא ולכתוב אותה.
// בלי זה הערך נכתב לעמודה בלי כותרת, והאתר (שקורא לפי שם-כותרת) מתעלם ממנו — וזה
// בדיוק מה שגרם ל"נשמר בדשבורד אבל לא הסתנכרן לאתר".
async function ensureProductColumns() {
  try {
    const hdr = (await readRange('Products!1:1'))[0] || [];
    if (hdr.indexOf('salePrice') === -1) {
      await gapi.client.sheets.spreadsheets.values.update({
        spreadsheetId: SHEET_ID, range: 'Products!O1', valueInputOption: 'RAW',
        resource: {values: [['salePrice']]}
      });
      console.log('[Carmel] added salePrice column (O) to Products');
    }
  } catch(e){ console.warn('ensureProductColumns', e); }
}

// עמודות רשימת העדכונים בלשונית Customers (I=updatesAt, J=updatesSource) — יצירת כותרות בלבד, רק אם I/J ריקות.
async function ensureCustomerColumns() {
  try {
    const hdr = (await readRange('Customers!1:1'))[0] || [];
    if (hdr.indexOf('updatesAt') === -1 && !hdr[8] && !hdr[9]) {
      await gapi.client.sheets.spreadsheets.values.update({
        spreadsheetId: SHEET_ID, range: 'Customers!I1:J1', valueInputOption: 'RAW',
        resource: {values: [['updatesAt','updatesSource']]}
      });
      console.log('[Carmel] added updatesAt/updatesSource columns (I:J) to Customers');
    }
  } catch(e){ console.warn('ensureCustomerColumns', e); }
}

async function readRange(range) {
  const r = await gapi.client.sheets.spreadsheets.values.get({spreadsheetId:SHEET_ID, range});
  return r.result.values || [];
}

async function appendRow(sheetName, row) {
  return gapi.client.sheets.spreadsheets.values.append({
    spreadsheetId: SHEET_ID,
    range: `${sheetName}!A:Z`,
    valueInputOption: 'RAW',
    insertDataOption: 'INSERT_ROWS',
    resource: {values:[row]}
  });
}

async function updateRow(sheetName, rowNum, row) {
  const endCol = String.fromCharCode(64 + row.length);
  return gapi.client.sheets.spreadsheets.values.update({
    spreadsheetId: SHEET_ID,
    range: `${sheetName}!A${rowNum}:${endCol}${rowNum}`,
    valueInputOption: 'RAW',
    resource: {values:[row]}
  });
}

/* ============ כתיבה בטוחה לגיליון (26.11.2026) ============
   עד עכשיו הדשבורד כתב לשורה "מיקום ברשימה המקומית + 2". כשהגיליון השתנה מאז הטעינה (הזמנה מהאתר,
   מחיקה ממכשיר אחר) הכתיבה נחתה על רשומה אחרת. מעכשיו כל כתיבה ומחיקה מאתרת קודם את השורה לפי המזהה
   שבעמודה A, וכותבת רק את התאים שהשתנו. */

// אם ספריית גוגל לא עלתה בפתיחה (קליטה חלשה) — מנסים שוב, במקום להישאר שבורים עד טעינה מחדש.
async function ensureGapi() {
  if (typeof gapi !== 'undefined' && gapi.client && gapi.client.sheets) return;
  await loadGapi();
}

// מספר השורה האמיתי של רשומה בגיליון לפי המזהה שלה (עמודה A). ‎-1 = הרשומה כבר לא קיימת בגיליון.
async function rowOf(sheetName, id, hintIdx) {
  await ensureGapi();
  const col = await readRange(sheetName + '!A2:A');
  const same = (i) => !!col[i] && String(col[i][0]) === String(id);
  if (hintIdx != null && hintIdx >= 0 && same(hintIdx)) return hintIdx + 2;
  for (let i = 0; i < col.length; i++) if (same(i)) return i + 2;
  return -1;
}

// כותב תאים בודדים בשורה אחת: cells = {J:'ready', L:'2026-…'}. שאר השורה לא נגעת.
async function writeCells(sheetName, rowNum, cells) {
  const data = Object.keys(cells).map(c => ({ range: `${sheetName}!${c}${rowNum}`, values: [[cells[c]]] }));
  if (!data.length) return;
  return gapi.client.sheets.spreadsheets.values.batchUpdate({ spreadsheetId: SHEET_ID, resource: { valueInputOption: 'RAW', data } });
}

// שורה שלמה, אחרי איתור לפי מזהה. מחזיר false כשהרשומה כבר לא בגיליון.
async function updateRowById(sheetName, id, hintIdx, row) {
  const r = await rowOf(sheetName, id, hintIdx);
  if (r < 0) return false;
  await updateRow(sheetName, r, row);
  return true;
}

// מחיקת שורה לפי מזהה. מחזיר false כשהיא כבר לא קיימת (נמחקה ממקום אחר) — ואז לא מוחקים כלום.
async function deleteRowById(sheetName, id, hintIdx) {
  const r = await rowOf(sheetName, id, hintIdx);
  if (r < 0) return false;
  await gapi.client.sheets.spreadsheets.batchUpdate({
    spreadsheetId: SHEET_ID,
    resource: { requests: [{ deleteDimension: { range: { sheetId: await getSheetId(sheetName), dimension: 'ROWS', startIndex: r - 1, endIndex: r } } }] }
  });
  return true;
}

// הרשומה נמחקה ממקום אחר: מודיעים ומרעננים, במקום לכתוב על שורה של מישהו אחר.
async function rowGone(what) {
  setSync('err', 'הרשימה השתנתה');
  alert((what || 'הרשומה') + ' כבר לא בגיליון (נמחק ממכשיר אחר). הנתונים מתרעננים עכשיו.');
  try { await syncAll(); } catch (e) {}
}

// ההתחברות פגה באמצע שמירה: הודעה שמתאימה גם לטלפון (בלי "F5") + התג האדום הופך לכפתור התחברות.
function needRelogin(what) {
  setSyncRelogin();
  alert('ההתחברות לגוגל פגה — ' + (what || 'השינוי') + ' לא נשמר בגיליון.\nלחצי על התג האדום למעלה ("ההתחברות פגה") כדי להתחבר מחדש, ואז נסי שוב.');
}

// הודעת שגיאה קריאה מתשובת גוגל.
function gErr(e) { return (e && e.result && e.result.error && e.result.error.message) || (e && e.message) || 'תקלת רשת'; }

/* ---- מלאי: שילוב עם מה שנמכר בינתיים ----
   הדשבורד כותב שורת מוצר שלמה. אם מאז הטעינה ירד מלאי בגיליון (הזמנה מהאתר), כתיבה של הכמות המקומית
   הייתה מחזירה את המלאי שכבר נמכר. לכן זוכרים מה היה בגיליון בסנכרון האחרון (_prodBase), קוראים את הכמות
   העדכנית רגע לפני הכתיבה, ומחילים רק את ההפרש שקרן עשתה. */
let _prodBase = {};                     // id -> {qty, flavors} כפי שהיו בגיליון בסנכרון/בכתיבה האחרונים
let _prodQueue = Promise.resolve();     // כתיבות מוצר אחת אחרי השנייה (לחיצות מהירות על + / −)
function snapProdBase() {
  _prodBase = {};
  (db.products || []).forEach(p => { _prodBase[p.id] = { qty: parseInt(p.qty) || 0, flavors: p.flavors || '' }; });
}
function mergeStock(base, local, fresh) {
  if (!base || (fresh.qty === base.qty && fresh.flavors === base.flavors)) return local;
  const lf = parseFlavors(local.flavors, local.qty);
  if (lf.length) {
    const toMap = (s, q) => { const m = {}; parseFlavors(s, q).forEach(f => { m[f.name] = f.qty; }); return m; };
    const bf = toMap(base.flavors, base.qty), ff = toMap(fresh.flavors, fresh.qty);
    const out = lf.map(f => ({
      name: f.name,
      qty: (f.name in bf && f.name in ff) ? Math.max(0, ff[f.name] + (f.qty - bf[f.name])) : f.qty
    }));
    return { qty: flavorsTotalQty(out), flavors: serializeFlavors(out) };
  }
  return { qty: Math.max(0, fresh.qty + ((parseInt(local.qty) || 0) - base.qty)), flavors: local.flavors || '' };
}

/* ============ SYNC ============ */
// קוד השגיאה שחזר מגוגל (401 = ההתחברות פגה). 0 = לא הגיעה תשובה בכלל (אין רשת).
function syncErrCode(e) {
  if (!e) return 0;
  const c = e.status || (e.result && e.result.error && e.result.error.code) || 0;
  return Number(c) || 0;
}

// ההתחברות לגוגל פגה: התג האדום הופך לכפתור התחברות, במקום "שגיאת סנכרון" שלא אומרת מה לעשות.
function setSyncRelogin() {
  setSync('err', 'ההתחברות פגה — לחצי כאן');
  const el = document.getElementById('syncStatus');
  el.style.cursor = 'pointer';
  el.onclick = reloginFromSync;
}

// גוגל זיהה את המשתמש אבל דחה את הגישה לגיליון (403): כמעט תמיד כניסה בלי תיבת הסימון של הגיליונות.
// התג הופך לכפתור שמתחבר מחדש עם מסך ההסכמה, במקום "שגיאת סנכרון (403)" שלא אומרת מה לעשות.
function setSyncNoAccess() {
  setSync('err', 'אין הרשאה לגיליון — לחצי כאן');
  const el = document.getElementById('syncStatus');
  el.style.cursor = 'pointer';
  el.onclick = () => {
    setForceConsent(true);
    alert('הכניסה נעשתה בלי הרשאה לגיליון.\nעכשיו ייפתח מסך של Google — סמני בו את התיבה של Google Sheets (או "בחר הכל") ורק אז לחצי "המשך".');
    reloginFromSync();
  };
}

async function reloginFromSync() {
  // טלפון (כניסה ישירה): הולכים לגוגל וחוזרים לדשבורד באותה לשונית. מה שלא נשמר לגיליון כבר קיבל התראה בזמן אמת.
  if (loginMode() === 'direct' || !tokenClient) { startLogin('direct'); return; }
  // מחשב: חלון גוגל, ואז ממשיכים מאותו מקום בלי לטעון את הדף מחדש.
  setSync('syncing', 'מתחבר...');
  const ok = await new Promise((resolve) => {
    _tokenRefreshResolve = resolve;
    try { tokenClient.requestAccessToken({prompt: forceConsent() ? 'consent' : 'select_account'}); }
    catch (e) { _tokenRefreshResolve = null; resolve(false); return; }
    setTimeout(() => { if (_tokenRefreshResolve === resolve) { _tokenRefreshResolve = null; resolve(false); } }, 120000);
  });
  if (!ok) { if (forceConsent()) setSyncNoAccess(); else setSyncRelogin(); return; }
  try { await syncAll(); } catch (e) {}
}

const _loadFailed = {};   // לשוניות שהקריאה האחרונה שלהן נכשלה (Expenses/Recipes/Products/Settings/Waitlist)
let _lastSyncAt = 0;

/* סנכרון אוטומטי: כשחוזרים ללשונית וכל 3 דקות. בלי זה הזמנות חדשות מהאתר, קבלות ומלאי הופיעו רק אחרי
   לחיצה על "סנכרון", והדשבורד עבד על תמונה ישנה. לא מפריע באמצע עבודה: לא רץ כשחלון פתוח, כשמקלידים,
   כשיש הזמנה חדשה באמצע מילוי או כששמירה בדרך. לא פותח חלון התחברות לבד — רק מסמן שההתחברות פגה. */
function autoSyncOk() {
  if (!_appShown || !user || document.visibilityState !== 'visible') return false;
  if (document.querySelector('.modal.show')) return false;
  const st = document.getElementById('syncStatus');
  if (st && st.classList.contains('syncing')) return false;
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return false;
  if (typeof pickedItems !== 'undefined' && pickedItems.length) return false;
  return true;
}
async function autoSync() {
  if (!autoSyncOk() || Date.now() - _lastSyncAt < 60000) return;
  if (!(user.expiry && user.expiry > Date.now() + 10000)) {
    const st = document.getElementById('syncStatus');
    if (st && !st.onclick) setSyncRelogin();
    return;
  }
  try { await syncAll(); } catch (e) {}
}
document.addEventListener('visibilitychange', () => { autoSync(); });
setInterval(autoSync, 180000);

async function syncAll(_retried) {
  setSync('syncing', 'מסנכרן...');
  // האישור מגוגל תקף שעה. בלי הבדיקה הזו, סנכרון אחרי שעה נכשל ב-"שגיאת סנכרון" בלי הסבר (25.11.2026).
  const tokOk = await ensureToken();
  if (!tokOk || !accessToken) { setSyncRelogin(); throw new Error('token_expired'); }
  try { await _prodQueue; } catch(e){}   // כתיבת מלאי שעדיין בדרך מסתיימת לפני שקוראים מחדש
  try {
    await ensureGapi();
    try { gapi.client.setToken({access_token: accessToken}); } catch(e){}
    // קריאה שנכשלה ≠ "הלשונית ריקה". בלי ההבחנה הזו נוצרה שורת הגדרות כפולה בכל תקלה רגעית (4 שורות
    // __settings__ עד 19.11.2026), והוצאות/מתכונים/הגדרות "נעלמו" עד הסנכרון הבא (26.11.2026).
    // לשונית שעוד לא קיימת (גוגל מחזיר 400) = ריקה באמת. התחברות שפגה (401) עוצרת את כל הסנכרון.
    const soft = (range, key) => readRange(range).then(
      v => { _loadFailed[key] = false; return v; },
      e => { const c = syncErrCode(e); if (c === 401) throw e; if (c === 400) { _loadFailed[key] = false; return []; } _loadFailed[key] = true; return null; });
    const [cust, ord, exp, rec, prod, setg, wl] = await Promise.all([
      readRange('Customers!A2:J'), // עד J: כולל updatesAt (I) + updatesSource (J) — רשימת העדכונים בוואטסאפ
      readRange('Orders!A2:S'), // עד S: total (O), itemsJSON (P), receiptUrl (Q), time (R), payChoice (S)
      soft('Expenses!A2:F', 'Expenses'),
      soft('Recipes!A2:H', 'Recipes'),
      soft('Products!A2:O', 'Products'),
      soft('Settings!A2:B', 'Settings'),
      soft('Waitlist!A2:H', 'Waitlist') // "עדכני אותי כשחוזר" — הלשונית נוצרת בפעם הראשונה שלקוח נרשם
    ]);
    const prodOk = !_loadFailed.Products;
    db.customers = cust.map(r => rowToCust(r));
    db.orders = ord.map(r => rowToOrder(r));
    // לשונית שהקריאה שלה נכשלה שומרת את מה שכבר היה במכשיר (לא מתאפסת).
    if (exp)  db.expenses = exp.map(r => rowToExp(r));
    if (rec)  db.recipes = rec.map(r => rowToRecipe(r));
    if (prod) { db.products = prod.map(r => rowToProd(r)); snapProdBase(); }
    if (setg) db.settings = settingsRowsToObj(setg);
    if (wl)   db.waitlist = wl.map(r => rowToWait(r));
    ['customers','orders','expenses','recipes','products','waitlist'].forEach(k => { if (!db[k]) db[k] = []; });
    if (!db.settings) db.settings = {};
    // Make sure the public-facing "__settings__" row exists so the live site reads
    // the open hours/days with NO Apps Script deploy. Only writes when missing —
    // afterwards saveOrderSettings keeps it in sync. This auto-publishes whatever
    // Keren already saved, just by opening the dashboard (no extra click).
    try {
      if (prodOk && !(db.products||[]).some(p=>p.id==='__settings__') && db.settings && Object.keys(db.settings).length) {
        await writeSettingsProductRow({
          acceptingOrders: String(db.settings.acceptingOrders!=null?db.settings.acceptingOrders:'1'),
          leadDays:        String(db.settings.leadDays!=null?db.settings.leadDays:'2'),
          closedMessage:   String(db.settings.closedMessage||DEFAULT_SETTINGS.closedMessage),
          hours:           String(db.settings.hours||DEFAULT_SETTINGS.hours),
          overrides:       String(db.settings.overrides||'[]')
        });
      }
    } catch(e){ console.warn('settings row migrate', e); }
    refreshRecipesList();
    saveCache();
    renderAll();
    _lastSyncAt = Date.now();
    if (!prodOk) setSync('err', 'המוצרים לא נטענו — לחצי סנכרון');
    else if (Object.keys(_loadFailed).some(k => _loadFailed[k])) setSync('err', 'חלק מהנתונים לא נטענו — לחצי סנכרון');
    else setSync('ok', 'מסונכרן');
  } catch(e) {
    console.error('syncAll', e);
    const code = syncErrCode(e);
    if (code === 401) {
      // גוגל דחה את האישור למרות שלפי השעון הוא עוד תקף — מנסים לחדש פעם אחת ולסנכרן שוב.
      if (!_retried) {
        if (user) user.expiry = 0;
        if (await ensureToken()) return syncAll(true);
      }
      setSyncRelogin();
    } else if (code === 403) {
      setSyncNoAccess();
    } else if (!code && typeof navigator !== 'undefined' && navigator.onLine === false) {
      setSync('err', 'אין אינטרנט — נסי שוב');
    } else {
      // הקוד בסוגריים — כדי שצילום מסך יספיק לאבחון.
      setSync('err', 'שגיאת סנכרון (' + (code || (e && e.message ? String(e.message).slice(0, 40) : '?')) + ')');
    }
    throw e;
  }
}

function setSync(kind, txt) {
  const el = document.getElementById('syncStatus');
  el.className = 'sync-status ' + kind;
  el.textContent = txt;
  el.onclick = null; el.style.cursor = '';
}

function loadCache() {
  try {
    const c = localStorage.getItem(CACHE_KEY);
    if (c) db = JSON.parse(c);
    if (!db.customers) db.customers = [];
    if (!db.orders) db.orders = [];
    if (!db.expenses) db.expenses = [];
    if (!db.recipes) db.recipes = [];
    if (!db.products) db.products = [];
    if (!db.settings) db.settings = {};
  } catch(e){}
}
// המטמון הוא רק עותק מקומי להצגה מהירה/בלי רשת — הנתונים עצמם בגיליון. תמונות המוצרים כבדות,
// ובדפדפנים עם מגבלת זיכרון קטנה (אייפון: 5MB) המטמון עלול לא להיכנס. במקרה כזה מוותרים עליו
// במכשיר הזה ולא מפילים את הפעולה (לפני כן השמירה זרקה שגיאה והדשבורד הציג "אופליין" או נתקע).
function saveCache(){
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(db)); }
  catch(e) {
    try { localStorage.removeItem(CACHE_KEY); } catch(_){}
    console.warn('[Carmel] cache skipped (storage full)', e && e.name);
  }
}

function rowToWait(r){ return {id:r[0]||'', productId:r[1]||'', productName:r[2]||'', phone:r[3]||'', name:r[4]||'', createdAt:r[5]||'', notifiedAt:r[6]||'', status:r[7]||''}; }
function rowToCust(r){ return {id:r[0]||'', name:r[1]||'', phone:r[2]||'', address:r[3]||'', allergies:r[4]||'', notes:r[5]||'', createdAt:r[6]||'', lastOrder:r[7]||'', updatesAt:r[8]||'', updatesSource:r[9]||''}; }
// custToRow נשאר 8 עמודות (A:H) בכוונה — עריכת לקוח לא נוגעת באישור העדכונים (I:J).
function custToRow(c){ return [c.id, c.name, c.phone, c.address, c.allergies, c.notes, c.createdAt, c.lastOrder]; }
function rowToOrder(r){ return {id:r[0]||'', customerId:r[1]||'', name:r[2]||'', phone:r[3]||'', address:r[4]||'', fulfillment:r[5]||'pickup', date:r[6]||'', items:r[7]||'', notes:r[8]||'', status:r[9]||'new', createdAt:r[10]||'', updatedAt:r[11]||'', paid:(r[12]==='1'||r[12]===1||r[12]===true||String(r[12]).toLowerCase()==='true'), paymentMethod:r[13]||'', total:r[14]||'', receiptUrl:r[16]||'', time:r[17]||'', payChoice:r[18]||''}; }
function orderToRow(o){ return [o.id, o.customerId, o.name, o.phone, o.address, o.fulfillment, o.date, o.items, o.notes, o.status, o.createdAt, o.updatedAt, o.paid?'1':'0', o.paymentMethod||'']; }
// Israeli phone -> wa.me format (972XXXXXXXXX): handles leading 0 and 9-digit (no-0) forms.
// תאריך+שעה בשעון ישראל מתוך ISO (למשל 2026-09-11T05:57:04.696Z -> 11.09.2026 08:57)
function fmtDateTime(iso){ if(!iso) return '—'; const d=new Date(iso); if(isNaN(d)) return esc(String(iso)); try{ return d.toLocaleString('he-IL',{timeZone:'Asia/Jerusalem',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}); }catch(e){ return esc(String(iso)); } }
// טלפון נייד ישראלי תקין -> "05XXXXXXXX"; אחרת "" . מקבל 050-1234567 / +972 50 123 4567 / 972501234567 / 501234567 (בלי 0 מוביל).
function normalizeIlMobile(p){
  var d=String(p||'').replace(/\D/g,'');
  if(d.indexOf('972')===0) d='0'+d.slice(3);
  if(d.length===9 && d.charAt(0)==='5') d='0'+d;
  return /^05\d{8}$/.test(d) ? d : '';
}
// טלפון לתצוגה: 052-644-6814 (נייד), 03-123-4567 (קווי); אחרת כמו שהוא
function fmtPhone(p){ const m=normalizeIlMobile(p); if(m) return m.slice(0,3)+'-'+m.slice(3,6)+'-'+m.slice(6); let d=String(p||'').replace(/\D/g,''); if(d.indexOf('972')===0) d='0'+d.slice(3); if(d.length===9 && /^0[2-489]/.test(d)) return d.slice(0,2)+'-'+d.slice(2,5)+'-'+d.slice(5); return String(p||''); }
// המלאי השתנה → מבקשים מ-Meta למשוך את הקטלוג עכשיו (במקום לחכות לשעה). fire-and-forget, לא חוסם.
function pingCatalogSync(reason){ try { const base=AGENT_URL.endsWith('/')?AGENT_URL.slice(0,-1):AGENT_URL; fetch(base+'/api/catalog-push?reason='+encodeURIComponent(reason||'dashboard'), {method:'POST', keepalive:true}).catch(()=>{}); } catch(e){} }
function waPhone(p){ let d=String(p||'').replace(/\D/g,''); if(d.startsWith('972'))return d; if(d.startsWith('0'))return '972'+d.slice(1); if(d.length===9)return '972'+d; return d; }
const PAYMENT_METHODS = ['מזומן','ביט','פייבוקס','העברה בנקאית','אשראי','צ׳ק','אחר'];
function rowToExp(r){ return {id:r[0]||'', date:r[1]||'', category:r[2]||'', description:r[3]||'', amount:parseFloat(r[4])||0, vendor:r[5]||''}; }
function expToRow(e){ return [e.id, e.date, e.category, e.description, String(e.amount), e.vendor]; }
function rowToRecipe(r){ let ing=[]; try{ ing=JSON.parse(r[7]||'[]'); }catch(e){} return {id:r[0]||'', name:r[1]||'', yield:r[2]||'30', hours:r[3]||'2', rate:r[4]||'50', over:r[5]||'15', mult:r[6]||'2.5', ingredients:ing}; }
function recipeToRow(r){ return [r.id, r.name, String(r.yield), String(r.hours), String(r.rate), String(r.over), String(r.mult), JSON.stringify(r.ingredients||[])]; }
function rowToProd(r){
  return {
    id:        r[0]||'',
    name:      r[1]||'',
    desc:      r[2]||'',
    price:     parseFloat(r[3])||0,
    unit:      r[4]||'',
    qty:       parseInt(r[5])||0,
    kosher:    r[6]||'',
    img:       r[7]||'',
    published: (r[8]==='1'||r[8]===1||r[8]===true||String(r[8]).toLowerCase()==='true') ? 1 : 0,
    sortOrder: parseInt(r[9])||100,
    minOrder:  parseInt(r[10])||0,
    minNote:   r[11]||'',
    flavors:   r[12]||'',
    updatedAt: r[13]||'',
    salePrice: parseFloat(r[14])||0
  };
}
function prodToRow(p){
  return [
    p.id||'', p.name||'', p.desc||'',
    String(p.price||0), p.unit||'',
    String(p.qty||0), p.kosher||'',
    p.img||'', String(p.published?1:0),
    String(p.sortOrder||100),
    String(p.minOrder||0), p.minNote||'',
    p.flavors||'', p.updatedAt||'',
    String(p.salePrice||'')
  ];
}
// === FLAVORS HELPERS ===
// Format on disk: "name:qty|name:qty|..."
// Legacy format (no colon): "name|name|..." — when parsed, each flavor inherits productQty as fallback
//   so existing data keeps working until the admin opens & re-saves the product.
function parseFlavors(str, productQty) {
  if (!str) return [];
  return String(str).split('|').map(s => s.trim()).filter(Boolean).map(piece => {
    const colonIdx = piece.lastIndexOf(':');
    if (colonIdx > 0 && /^\d+$/.test(piece.slice(colonIdx+1).trim())) {
      return {name: piece.slice(0, colonIdx).trim(), qty: parseInt(piece.slice(colonIdx+1).trim())||0};
    }
    return {name: piece, qty: parseInt(productQty)||0};
  });
}
function serializeFlavors(arr) {
  if (!arr || !arr.length) return '';
  return arr.filter(f => f.name).map(f => `${f.name}:${Math.max(0, parseInt(f.qty)||0)}`).join('|');
}
function flavorsTotalQty(arr) {
  return (arr || []).reduce((s, f) => s + (parseInt(f.qty)||0), 0);
}

/* ============ ORDER SETTINGS (open hours / lead time / closed message) ============ */
// Keren controls when the public site accepts orders. Stored as key/value rows in
// a "Settings" sheet; the public site reads them through the Apps Script. Defaults
// below = "always open, 2 days lead" so nothing changes on the site until she edits.
const SETTINGS_DAYS = ['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת']; // index = getDay() (0=Sunday)
let _overrides = []; // working list of special-date overrides [{date,open}] for the settings form
const DEFAULT_SETTINGS = {
  acceptingOrders: '1',
  leadDays: '2',
  closedMessage: 'כרגע איננו מקבלים הזמנות 💛 נשמח לקבל את הזמנתכם כשנפתח שוב.',
  overrides: '[]',
  hours: JSON.stringify([
    {open:true,from:'00:00',to:'23:59'},{open:true,from:'00:00',to:'23:59'},
    {open:true,from:'00:00',to:'23:59'},{open:true,from:'00:00',to:'23:59'},
    {open:true,from:'00:00',to:'23:59'},{open:true,from:'00:00',to:'23:59'},
    {open:true,from:'00:00',to:'23:59'}
  ])
};
function settingsRowsToObj(rows){ const o={}; (rows||[]).forEach(r=>{ const k=String(r[0]||'').trim(); if(k) o[k]=r[1]; }); return o; }
function isAcceptingValue(v){ const s=String(v==null?'':v).trim().toLowerCase(); return !(s==='0'||s==='false'||s==='no'||s===''); }

function renderSettings(){
  const s = Object.assign({}, DEFAULT_SETTINGS, db.settings||{});
  const acc = document.getElementById('setAccepting'); if (acc) acc.checked = isAcceptingValue(s.acceptingOrders);
  const lead = document.getElementById('setLeadDays'); if (lead) lead.value = parseInt(s.leadDays,10)||0;
  const msg = document.getElementById('setClosedMsg'); if (msg) msg.value = s.closedMessage||'';
  let hours; try { hours = JSON.parse(s.hours); } catch(e) { hours = null; }
  if (!Array.isArray(hours) || hours.length < 7) hours = JSON.parse(DEFAULT_SETTINGS.hours);
  const el = document.getElementById('hoursRows');
  if (el) el.innerHTML = SETTINGS_DAYS.map((dn,i)=>{
    const d = hours[i] || {open:false, from:'09:00', to:'20:00'};
    return `<div class="hours-row" data-day="${i}" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:9px 0;border-bottom:1px solid #f0e0d0">
      <label style="display:flex;align-items:center;gap:8px;min-width:110px;cursor:pointer;font-weight:600">
        <input type="checkbox" class="h-open" ${d.open?'checked':''} style="width:18px;height:18px;cursor:pointer"> ${dn}
      </label>
      <input type="time" class="h-from" value="${esc(d.from||'09:00')}" style="padding:6px 8px;border:1px solid var(--bd);border-radius:6px;background:#fff">
      <span style="color:var(--mute)">עד</span>
      <input type="time" class="h-to" value="${esc(d.to||'20:00')}" style="padding:6px 8px;border:1px solid var(--bd);border-radius:6px;background:#fff">
    </div>`;
  }).join('');
  try { _overrides = JSON.parse(s.overrides); } catch(e) { _overrides = []; }
  if (!Array.isArray(_overrides)) _overrides = [];
  renderOverridesList();
}

// Hebrew weekday + DD/MM label for a yyyy-mm-dd date.
function fmtOverrideDate(iso){
  const p = String(iso).split('-'); if (p.length!==3) return iso;
  const d = new Date(+p[0], +p[1]-1, +p[2]);
  return SETTINGS_DAYS[d.getDay()] + ' · ' + p[2] + '/' + p[1] + '/' + p[0];
}
function renderOverridesList(){
  const el = document.getElementById('overridesList');
  if (!el) return;
  const list = (_overrides||[]).slice().sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  if (!list.length) { el.innerHTML = '<div style="color:var(--mute);font-size:13px">אין תאריכים מיוחדים. הכל לפי שעות הפתיחה הקבועות.</div>'; return; }
  el.innerHTML = list.map(o=>{
    const isOpen = !!o.open;
    const tag = isOpen
      ? '<span class="tag ready">פתוח</span>'
      : '<span class="tag" style="background:#ffebee;color:var(--err)">סגור</span>';
    return `<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid #f0e0d0">
      <span style="min-width:170px;font-weight:600">${esc(fmtOverrideDate(o.date))}</span>
      ${tag}
      <button class="btn btn-d" style="padding:4px 10px;font-size:12px;margin-inline-start:auto" onclick="removeOverride('${esc(o.date)}')">הסר</button>
    </div>`;
  }).join('');
}
function addOverride(){
  const date = (document.getElementById('ovDate')||{}).value;
  const open = (document.getElementById('ovOpen')||{}).value === '1';
  if (!date) { toast('בחרי תאריך','err'); return; }
  _overrides = (_overrides||[]).filter(o=>o.date!==date); // one entry per date
  _overrides.push({date, open});
  document.getElementById('ovDate').value = '';
  renderOverridesList();
}
function removeOverride(date){
  _overrides = (_overrides||[]).filter(o=>o.date!==date);
  renderOverridesList();
}

// Write the 4 known settings rows (+ header) to the Settings sheet. Always the same
// shape, so it overwrites cleanly with no stale rows.
async function writeSettings(s){
  const rows = [
    ['key','value'],
    ['acceptingOrders', s.acceptingOrders],
    ['leadDays', s.leadDays],
    ['closedMessage', s.closedMessage],
    ['hours', s.hours],
    ['overrides', s.overrides || '[]']
  ];
  await gapi.client.sheets.spreadsheets.values.update({
    spreadsheetId: SHEET_ID, range: 'Settings!A1:B'+rows.length, valueInputOption: 'RAW',
    resource: { values: rows }
  });
}

// Mirror the settings into a hidden "__settings__" row in the Products sheet, so
// the PUBLIC site can read them through the already-deployed products endpoint
// (?action=products) with no Apps Script deploy. The public site hides this row.
async function writeSettingsProductRow(s){
  const now = new Date().toISOString();
  const row = prodToRow({
    id:'__settings__', name:'__settings__', desc: JSON.stringify(s),
    price:0, unit:'', qty:0, kosher:'', img:'', published:1,
    sortOrder:99999, minOrder:0, minNote:'', flavors:'', updatedAt:now
  });
  const idx = (db.products||[]).findIndex(p=>p.id==='__settings__');
  // השורה מאותרת לפי המזהה שלה בגיליון (ולא לפי מיקום מקומי), כדי לא לכתוב הגדרות על שורת מוצר.
  if (idx >= 0 && await updateRowById('Products', '__settings__', idx, row)) {
    pingCatalogSync('manual-order');
  } else {
    await appendRow('Products', row);
    pingCatalogSync('manual-order');
    db.products = db.products || [];
    if (idx < 0) db.products.push(rowToProd(row)); // keep a local copy so the next save updates instead of appending again
  }
}

async function saveOrderSettings(){
  // ההגדרות לא נטענו מהגיליון (תקלה רגעית) — המסך מציג ברירות מחדל, ושמירה הייתה דורסת את השעות האמיתיות.
  if (_loadFailed.Settings) { alert('ההגדרות לא נטענו מהגיליון בסנכרון האחרון, ולכן אי אפשר לשמור עכשיו.\nלחצי "סנכרון" ונסי שוב.'); return false; }
  const accepting = document.getElementById('setAccepting').checked ? '1' : '0';
  const leadDays = String(Math.max(0, parseInt(document.getElementById('setLeadDays').value,10)||0));
  const closedMessage = document.getElementById('setClosedMsg').value.trim() || DEFAULT_SETTINGS.closedMessage;
  const hours = Array.from(document.querySelectorAll('#hoursRows .hours-row')).map(row=>({
    open: row.querySelector('.h-open').checked,
    from: row.querySelector('.h-from').value || '00:00',
    to:   row.querySelector('.h-to').value   || '23:59'
  }));
  const s = { acceptingOrders: accepting, leadDays, closedMessage, hours: JSON.stringify(hours), overrides: JSON.stringify(_overrides||[]) };
  db.settings = s; saveCache();
  const ok = await ensureToken();
  if (!ok || !accessToken) { needRelogin('ההגדרות'); return false; }
  setSync('syncing','שומר...');
  try {
    await ensureGapi();
    gapi.client.setToken({access_token: accessToken});
    await writeSettings(s);
    await writeSettingsProductRow(s);
    setSync('ok','מסונכרן'); toast('ההגדרות נשמרו ✓','ok');
    return true;
  } catch(e) { console.error(e); setSync('err','שגיאת שמירה'); alert('שמירת ההגדרות נכשלה (' + gErr(e) + '). נסי שוב.'); return false; }
}

/* ============ UI BINDING ============ */
function bindUI() {
  document.querySelectorAll('.tab').forEach(t => t.onclick = () => switchTab(t.dataset.page));
  document.getElementById('oFulfill').onchange = (e) => {
    document.getElementById('addrField').style.display = e.target.value === 'delivery' ? 'block' : 'none';
  };
  document.getElementById('custSearch').oninput = renderCustomers;
  // Init pricing rows + show initial overhead total
  for (let i=0; i<5; i++) addIngrRow();
  updateOverTotal();
  // Init P&L month select
  initMonthSelect();
  // Init recipes dropdown
  refreshRecipesList();
}

function switchTab(page) {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.page===page));
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id==='page-'+page));
  if (page==='history') renderHistory();
  if (page==='calendar') renderCalendar();
  if (page==='pnl') renderPL();
  if (page==='expenses') renderExpenses();
  if (page==='shopping') generateShoppingList();
  if (page==='products') renderProducts();
  if (page==='settings') renderSettings();
  if (page==='assistant') initAssistant();
  if (page==='analytics') renderAnalytics();
  if (page==='neworder') renderPickedItems();
}

function renderAll() {
  renderToday(); renderKanban(); renderCustomers(); renderProducts();
  if (document.getElementById('page-history').classList.contains('active')) renderHistory();
  if (document.getElementById('page-calendar').classList.contains('active')) renderCalendar();
  if (document.getElementById('page-pnl').classList.contains('active')) renderPL();
  if (document.getElementById('page-expenses').classList.contains('active')) renderExpenses();
  if (document.getElementById('page-settings').classList.contains('active')) renderSettings();
  queueReceiptStatus();
}

/* ============ TODAY ============ */
function renderToday() {
  renderWaitSummary();
  const today = todayStr(), tomorrow = addDaysStr(today, 1);
  const open = db.orders.filter(o => o.status!=='delivered');
  const todayOrd = db.orders.filter(o => o.date===today);
  const tomorrowOrd = db.orders.filter(o => o.date===tomorrow);
  const monthRev = db.orders.filter(o => o.date && o.date.startsWith(today.slice(0,7))).reduce((s,o)=>s+orderTotal(o), 0);

  const kp = [
    {l:'הזמנות פתוחות', v:open.length, s:''},
    {l:'היום', v:todayOrd.length, s:todayOrd.length?'🔥':'', cls: todayOrd.length?'urgent':''},
    {l:'מחר', v:tomorrowOrd.length, s:''},
    {l:'הכנסות החודש', v:'₪'+Math.round(monthRev), s:'', cls:'good'},
    {l:'סה״כ לקוחות', v:db.customers.length, s:''},
    {l:'מאושרים לעדכונים', v:optinCustomers().length, s:'💛'}
  ];
  document.getElementById('kpis').innerHTML = kp.map(k=>`<div class="kpi ${k.cls||''}"><div class="lab">${k.l}</div><div class="val">${k.v}</div><div class="sub">${k.s}</div></div>`).join('');

  const urgent = [...todayOrd, ...tomorrowOrd].filter(o=>o.status!=='delivered').slice(0,8);
  document.getElementById('urgentOrders').innerHTML = urgent.length ?
    urgent.map(o=>`<div style="padding:10px;border-bottom:1px solid #f0e0d0;cursor:pointer" onclick="showOrder('${o.id}')"><strong>${esc(o.name)}</strong> · ${esc(o.date)}${o.time?' 🕒 '+esc(o.time):''} · ${esc(o.items.slice(0,50))}${o.items.length>50?'...':''} <span class="tag ${o.status}">${stLabel(o.status)}</span></div>`).join('') :
    '<div style="color:var(--mute)">אין הזמנות דחופות</div>';

  const recent = [...db.orders].sort((a,b)=>(b.updatedAt||b.createdAt||'').localeCompare(a.updatedAt||a.createdAt||'')).slice(0,5);
  document.getElementById('activity').innerHTML = recent.length ?
    recent.map(o=>`<div style="padding:8px 0;border-bottom:1px solid #f0e0d0;font-size:13px"><strong>${esc(o.name)}</strong> · <span class="tag ${o.status}">${stLabel(o.status)}</span> · ${esc(o.date)}</div>`).join('') :
    '<div style="color:var(--mute)">אין פעילות</div>';
}

// Match an order-item line to a product in db.products. Returns {product, qty} or null.
// Heuristics: numeric qty + substring match on product name (first 4 chars) or known aliases.
const PRODUCT_ALIASES = {
  maroc:  ['מרוק'],
  choco:  ['שוקול'],
  rolled: ['מגולגל'],
  tahini: ['טחינ'],
  almond: ['חמאה','שקד'],
  butter: ['חמאה','שקד'], // legacy id
  yoyo:   ['יויו']
};
function matchProductLine(line) {
  const m = line.match(/(\d+)\s*(מארז|יח׳?|כדור|יחידות)?/);
  if (!m) return null;
  const qty = parseInt(m[1]);
  if (!qty) return null;
  // קודם כול שם מוצר מלא שמופיע בשורה (הארוך ביותר). ההתאמה לפי 4 אותיות ראשונות נשארת רק כגיבוי —
  // היא תפסה את המוצר הראשון שמתחיל ב"עוגי…" לכל העוגיות ונתנה סכום שגוי.
  const named = (db.products||[]).filter(p => p.name && p.id !== '__settings__' && line.includes(p.name)).sort((a,b) => b.name.length - a.name.length)[0];
  if (named) return {product:named, qty};
  for (const p of (db.products||[])) {
    if (!p.name || p.id === '__settings__') continue;
    const aliases = PRODUCT_ALIASES[p.id] || [];
    if (line.includes(p.name.slice(0,4)) || aliases.some(a => line.includes(a))) {
      return {product:p, qty};
    }
  }
  return null;
}
function orderTotal(o) {
  // הסכום המדויק מהגיליון (עמודת total — כולל שורת משלוח כשיש). נפילה לפרסור הטקסט רק להזמנות ישנות בלי סכום.
  const sheetTotal = parseFloat(o.total);
  if (sheetTotal > 0) return sheetTotal;
  let total = 0;
  if (!o.items) return 0;
  o.items.split(/[,\n]/).forEach(line => {
    const m = matchProductLine(line);
    if (m) total += m.qty * m.product.price;
  });
  return total;
}

/* ============ KANBAN ============ */
// renderKanban — הועבר לסוף הקובץ (מיון לפי מועד, נמסר 3 ימים + היסטוריה)

function kanbanCard(o) {
  const today = todayStr();
  let cls = '';
  if (o.date === today) cls = 'today';
  else if (o.date < today && o.status !== 'delivered') cls = 'urgent';
  const payBadge = o.paid
    ? `<span style="background:#e8f5e9;color:var(--ok);font-size:11px;font-weight:600;padding:2px 8px;border-radius:8px">₪${Math.round(orderTotal(o))} · שולם${o.paymentMethod?' · '+esc(o.paymentMethod):''}</span>`
    : `<span style="background:#ffebee;color:var(--err);font-size:11px;font-weight:600;padding:2px 8px;border-radius:8px">₪${Math.round(orderTotal(o))} · חוב פתוח</span>`;
  return `<div class="kcard ${cls}" draggable="true" ondragstart="event.dataTransfer.setData('id','${o.id}');this.classList.add('dragging')" ondragend="this.classList.remove('dragging')" onclick="showOrder('${o.id}')">
    <div class="n">${esc(o.name)}</div>
    <div class="d">📅 ${esc(o.date)}${o.time?' · 🕒 '+esc(o.time):''} · ${o.fulfillment==='delivery'?'🚚 משלוח':'🏠 איסוף'} ${dayTag(o)}</div>
    <div class="it">${esc(o.items.slice(0,80))}${o.items.length>80?'...':''}</div>
    <div class="ph">📞 ${esc(fmtPhone(o.phone))}</div>
    <div style="margin-top:6px">${payBadge}${o.receiptUrl?` <span data-rcpt="${o.id}" title="קבלה ללקוח" style="font-size:11px">${rcptBadge(_rcpt[o.id])}</span>`:''}</div>
  </div>`;
}

async function dropOrder(ev, status) {
  ev.preventDefault();
  document.querySelectorAll('.kcol').forEach(c => c.classList.remove('drag-over'));
  const id = ev.dataTransfer.getData('id');
  const o = db.orders.find(x => x.id === id);
  if (!o || o.status === status) return;
  await changeOrder(id, { status }, ['status']);
}

// כותב להזמנה רק את התאים שהשתנו (ולא את כל השורה), אחרי איתור השורה לפי מזהה ההזמנה.
// fields: 'status' / 'paid' / 'paymentMethod'. מחזיר true רק כשהשינוי באמת נשמר בגיליון.
const ORDER_COL = { status: 'J', paid: 'M', paymentMethod: 'N' };
async function updateOrderRow(o, fields) {
  const idx = db.orders.findIndex(x => x.id === o.id);
  if (idx < 0) return false;
  const ok = await ensureToken();
  if (!ok || !accessToken) { needRelogin('השינוי בהזמנה'); return false; }
  setSync('syncing', 'שומר...');
  try {
    await ensureGapi();
    gapi.client.setToken({access_token: accessToken});
    const row = await rowOf('Orders', o.id, idx);
    if (row < 0) { await rowGone('ההזמנה'); return false; }
    const cells = { L: o.updatedAt || '' };
    (fields || ['status', 'paid', 'paymentMethod']).forEach(f => { cells[ORDER_COL[f]] = f === 'paid' ? (o.paid ? '1' : '0') : (o[f] || ''); });
    await writeCells('Orders', row, cells);
    setSync('ok', 'מסונכרן');
    return true;
  } catch(e) { console.error(e); setSync('err','שגיאת שמירה'); alert('השמירה נכשלה (תקלת רשת?). נסי שוב.'); return false; }
}
// שינוי בהזמנה שמוצג מיד, ואם השמירה נכשלה — חוזר למה שהיה (כדי שהמסך לא יראה משהו שלא נשמר).
async function changeOrder(id, patch, fields) {
  const o = db.orders.find(x => x.id === id); if (!o) return false;
  const prev = {}; Object.keys(patch).forEach(k => { prev[k] = o[k]; });
  prev.updatedAt = o.updatedAt;
  Object.assign(o, patch); o.updatedAt = new Date().toISOString();
  saveCache(); renderAll();
  if (document.getElementById('orderModal').classList.contains('show')) showOrder(id);
  const ok = await updateOrderRow(o, fields);
  if (!ok) {
    const cur = db.orders.find(x => x.id === id);   // אחרי "הרשומה נמחקה" הרשימה כבר התרעננה
    if (cur === o) { Object.assign(o, prev); saveCache(); renderAll(); if (document.getElementById('orderModal').classList.contains('show')) showOrder(id); }
  }
  return ok;
}

/* ============ ORDER DETAIL ============ */
function showOrder(id) {
  const o = db.orders.find(x => x.id === id); if (!o) return;
  document.getElementById('omTitle').textContent = 'הזמנה: ' + o.name;
  const payOpts = ['<option value="">— בחרי —</option>']
    .concat(PAYMENT_METHODS.map(m => `<option value="${esc(m)}" ${o.paymentMethod===m?'selected':''}>${m}</option>`)).join('');
  const methodOpts = ['<option value="">— לא צוין —</option>']
    .concat(PAYMENT_METHODS.map(m => `<option value="${esc(m)}" ${o.paymentMethod===m?'selected':''}>${m}</option>`)).join('');
  document.getElementById('omBody').innerHTML = `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:16px">
      <div><strong>שם:</strong> ${esc(o.name)}</div>
      <div><strong>טלפון:</strong> <a href="tel:${esc(o.phone)}">${esc(fmtPhone(o.phone))}</a></div>
      <div><strong>תאריך מבוקש:</strong> ${esc(o.date)||'—'}${o.time?' · <strong>שעה:</strong> 🕒 '+esc(o.time):''}</div>
      <div><strong>מסירה:</strong> ${o.fulfillment==='delivery'?'🚚 משלוח':'🏠 איסוף עצמי'}</div>
      <div><strong>הוזמן ב:</strong> ${fmtDateTime(o.createdAt)}</div>
      <div><strong>סה״כ:</strong> ₪${Math.round(orderTotal(o))}${o.paymentMethod?' · '+esc(o.paymentMethod):''}</div>
      <div><strong>מקור:</strong> ${/וואטסאפ/.test(o.notes||'')?'📱 קטלוג וואטסאפ':(/הזמנת אתר/.test(o.notes||'')?'🌐 האתר':'✍️ ידני')}</div>
      ${o.updatedAt&&o.updatedAt!==o.createdAt?`<div><strong>עודכן:</strong> ${fmtDateTime(o.updatedAt)}</div>`:''}
      ${o.address?`<div style="grid-column:span 2"><strong>כתובת:</strong> ${esc(o.address)}</div>`:''}
    </div>
    <div style="margin-bottom:14px"><strong>פריטים:</strong><br>${esc(o.items).replace(/\n/g,'<br>')}</div>
    ${o.notes?`<div style="margin-bottom:14px;background:#fff3e0;padding:10px;border-radius:8px"><strong>הערות:</strong> ${esc(o.notes)}</div>`:''}
    <div style="margin-bottom:6px;font-weight:600;color:var(--ink2);font-size:13px">סטטוס הכנה</div>
    <div style="display:flex;gap:8px;margin-bottom:18px;flex-wrap:wrap">
      ${STATUSES.map(s=>`<button class="btn ${o.status===s.id?'btn-p':'btn-s'}" onclick="setOrderStatus('${o.id}','${s.id}')">${s.label}</button>`).join('')}
    </div>
    <div style="background:#FAF1E8;padding:14px;border-radius:10px;margin-bottom:14px">
      <div style="font-weight:600;color:var(--ink2);font-size:13px;margin-bottom:8px">תשלום</div>
      ${o.paid ? `
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <span class="pay-ok">✓ שולם${o.paymentMethod?' ב'+esc(o.paymentMethod):''}</span>
        ${o.receiptUrl ? '' : (o.paymentMethod ? '<span style="font-size:13px;color:var(--ink2)">הקבלה תישלח ללקוח תוך 2 דקות</span>' : '<span style="font-size:13px;color:var(--err)">בחרי אמצעי תשלום כדי שתצא קבלה:</span>')}
        ${o.paymentMethod ? '' : `<select onchange="onPayMethodChange('${o.id}', this.value)" style="padding:6px 10px;border:1px solid var(--bd);border-radius:6px;background:#fff;font-size:13px">${payOpts}</select>`}
        <button class="pay-cancel" onclick="unmarkPaid('${o.id}')">ביטול (טעות)</button>
      </div>` : `
      <div class="pay-open">לא שולם — חוב פתוח</div>
      ${o.payChoice?`<div style="font-size:13px;color:var(--ink2);margin-bottom:6px">הלקוח/ה בחר/ה באתר לשלם ב: <strong>${esc(o.payChoice)}</strong></div>`:''}
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px">
        <span style="color:var(--mute)">איך שולם?</span>
        <select onchange="onPayMethodChange('${o.id}', this.value)" style="padding:6px 10px;border:1px solid var(--bd);border-radius:6px;background:#fff;font-size:13px">${payOpts}</select>
        <button class="btn ${o.paymentMethod?'btn-p':'btn-dis'}" ${o.paymentMethod?'':'disabled'} onclick="markPaid('${o.id}')">✓ סמן כשולם</button>
      </div>
      <div class="pay-hint">${o.paymentMethod ? 'לחיצה אחת: ההזמנה תסומן שולם, ותוך 2 דקות הלקוח יקבל קבלה בוואטסאפ.' : 'בחרי אמצעי תשלום קודם. אחרי הסימון תישלח ללקוח קבלה בוואטסאפ אוטומטית.'}</div>`}
    </div>
    <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">
      ${o.receiptUrl ? `<div style="flex-basis:100%;background:#f3f9f3;border:1px solid #cfe8cf;padding:10px 12px;border-radius:10px;margin-bottom:4px">
        <div style="font-weight:600;color:var(--ink2);font-size:13px;margin-bottom:8px">🧾 קבלה מס׳ ${esc(rcptNumber(o.receiptUrl))} · <span id="rcpt-${o.id}">${rcptLabel(_rcpt[o.id])}</span></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <a class="btn btn-p" href="${esc(o.receiptUrl)}" target="_blank" rel="noopener">📄 פתיחה</a>
          <a class="btn btn-s" href="${esc(o.receiptUrl)}" download="kabala-${esc(rcptNumber(o.receiptUrl))}.pdf" target="_blank" rel="noopener">⬇️ הורדה</a>
          <button class="btn btn-s" onclick="resendReceipt('${o.id}')">📤 שלח שוב ללקוח</button>
          <a class="btn btn-s" href="https://wa.me/${waPhone(o.phone)}?text=${encodeURIComponent('שלום! מצורפת הקבלה על ההזמנה שלך מ-Carmel De-vries 🍪\n'+o.receiptUrl)}" target="_blank" rel="noopener">📱 שליחה ידנית</a>
        </div>
      </div>` : ''}
      <a class="btn btn-s" href="https://wa.me/${waPhone(o.phone)}" target="_blank">📱 לשיחת וואטסאפ עם הלקוח/ה</a>
      <button class="btn btn-d" onclick="deleteOrder('${o.id}')">🗑 מחק</button>
    </div>`;
  document.getElementById('orderModal').classList.add('show');
  if (o.receiptUrl) loadReceiptStatus([o.id]);
}

async function setOrderPaid(id, val) {
  // אמצעי התשלום נכתב יחד עם הסימון — הבוט מפיק קבלה רק כששניהם בגיליון.
  return changeOrder(id, { paid: !!val }, ['paid', 'paymentMethod']);
}
async function setOrderPaymentMethod(id, method) {
  return changeOrder(id, { paymentMethod: method }, ['paymentMethod']);
}

async function setOrderStatus(id, status) {
  return changeOrder(id, { status }, ['status']);
}

async function deleteOrder(id) {
  if (!confirm('למחוק את ההזמנה?')) return;
  const idx = db.orders.findIndex(x => x.id === id);
  if (idx < 0) return;
  const o = db.orders[idx];
  // הזמנה שלא נמסרה: הסקריפט מוחק ומחזיר את הפריטים למלאי (כולל לפי טעם). נמסרה: מחיקה בלבד.
  let viaScript = null;
  // בלי התחברות תקפה לא מוחקים כלום (קודם ההזמנה נעלמה מהמסך אבל נשארה בגיליון).
  const tokOk = await ensureToken();
  if (!tokOk || !accessToken) { needRelogin('המחיקה'); return; }
  try {
    const resp = await fetch(WEBAPP_URL, { method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, body: JSON.stringify({ action:'delete_order', id, token: accessToken }) });
    viaScript = await resp.json().catch(()=>null);
  } catch(e) { console.error(e); viaScript = null; }
  if (viaScript && (viaScript.ok || viaScript.error === 'not_found')) {
    db.orders.splice(idx,1);
    const rs = (viaScript.restocked || []);
    for (const r of rs) {
      const p = (db.products || []).find(x => String(x.id) === String(r.id));
      if (!p) continue;
      if (r.flavors !== undefined) p.flavors = r.flavors;
      if (r.productQty !== undefined) p.qty = r.productQty;
    }
    saveCache(); closeModal('orderModal'); renderAll();
    if (rs.length) { pingCatalogSync('order-deleted'); toast('נמחק · הוחזרו למלאי: ' + rs.map(r => (r.name || r.id) + (r.flavor ? ' (' + r.flavor + ')' : '') + ' ×' + r.qty).join(', '), 'ok'); }
    else toast(viaScript.status === 'delivered' ? 'נמחק (הזמנה שנמסרה — המלאי לא משתנה)' : 'נמחק', 'ok');
    return;
  }
  // הסקריפט לא זמין / גרסה ישנה — מחיקה ישירה של השורה כמו קודם, בלי החזרת מלאי
  // השורה מאותרת לפי מזהה ההזמנה; מהמסך היא יורדת רק אחרי שנמחקה באמת מהגיליון.
  try {
    await ensureGapi();
    await deleteRowById('Orders', id, idx);   // false = כבר לא בגיליון — אין מה למחוק
    const li = db.orders.findIndex(x => x.id === id);
    if (li >= 0) db.orders.splice(li, 1);
    saveCache(); closeModal('orderModal'); renderAll();
    toast(o.status === 'delivered' ? 'נמחק' : 'נמחק — המלאי לא הוחזר אוטומטית, לעדכן ידנית', 'ok');
  } catch(e){ console.error(e); alert('המחיקה נכשלה (' + gErr(e) + '). ההזמנה לא נמחקה — נסי שוב.'); }
}

async function getSheetId(name) {
  const meta = await gapi.client.sheets.spreadsheets.get({spreadsheetId:SHEET_ID});
  const s = meta.result.sheets.find(x=>x.properties.title===name);
  return s ? s.properties.sheetId : null;
}

/* ============ CUSTOMERS ============ */
function renderCustomers() {
  renderUpdCount();
  const q = (document.getElementById('custSearch')?.value||'').toLowerCase();
  const list = db.customers.filter(c => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q));
  if (!list.length) { document.getElementById('custList').innerHTML='<div style="text-align:center;padding:40px;color:var(--mute)">אין לקוחות עדיין</div>'; return; }
  document.getElementById('custList').innerHTML = `<table><thead><tr><th>שם</th><th>טלפון</th><th>כתובת</th><th>אלרגיות</th><th title="אישור לקבלת עדכונים בוואטסאפ: תאריך · מקור">עדכונים</th><th>הזמנות</th><th>פעולות</th></tr></thead><tbody>
    ${list.map(c=>{
      const ord = db.orders.filter(o=>o.customerId===c.id).length;
      const on = !!String(c.updatesAt||'').trim();
      return `<tr><td><a href="#" onclick="showCustCard('${c.id}');return false" style="color:var(--p)"><strong>${esc(c.name)}</strong></a></td><td><a href="tel:${esc(c.phone)}">${esc(fmtPhone(c.phone))}</a></td><td>${esc(c.address||'-')}</td><td>${esc(c.allergies||'-')}</td><td>${updBadge(c)}</td><td><a href="#" onclick="showCustCard('${c.id}');return false" style="color:var(--p);font-weight:600">${ord} 👁️</a></td><td class="row-actions"><button class="btn btn-s" style="padding:4px 10px;font-size:12px" onclick="editCust('${c.id}')">ערוך</button><button class="btn btn-s" style="padding:4px 10px;font-size:12px" title="${on?'הסרה מרשימת העדכונים':'סימון כמאושר/ת לעדכונים (רק אם ביקש/ה)'}" onclick="setCustomerUpdates('${c.id}',${on?'false':'true'})">${on?'🔕':'💛'}</button><a class="btn btn-s" style="padding:4px 10px;font-size:12px" href="https://wa.me/${waPhone(c.phone)}" rel="noopener" target="_blank">📱</a></td></tr>`;
    }).join('')}</tbody></table>`;
}

function showCustModal(){ editingCustId=null; document.getElementById('cmTitle').textContent='לקוח חדש'; ['cName','cPhone','cAddr','cAllergy','cNotes'].forEach(i=>document.getElementById(i).value=''); document.getElementById('custModal').classList.add('show'); }
function editCust(id){ const c=db.customers.find(x=>x.id===id); if(!c)return; editingCustId=id; document.getElementById('cmTitle').textContent='עריכת '+c.name; document.getElementById('cName').value=c.name; document.getElementById('cPhone').value=c.phone; document.getElementById('cAddr').value=c.address; document.getElementById('cAllergy').value=c.allergies; document.getElementById('cNotes').value=c.notes; document.getElementById('custModal').classList.add('show'); }
async function saveCust() {
  const name=document.getElementById('cName').value.trim();
  const phone=document.getElementById('cPhone').value.trim();
  if(!name||!phone){toast('שם וטלפון חובה','err');return;}
  const phoneN=normalizeIlMobile(phone); if(!phoneN){toast('טלפון נייד ישראלי לא תקין (05X-XXXXXXX)','err');return;}
  const c = editingCustId ? db.customers.find(x=>x.id===editingCustId) : {id:uid('c'),createdAt:new Date().toISOString(),lastOrder:''};
  c.name=name; c.phone=phoneN;
  c.address=document.getElementById('cAddr').value.trim();
  c.allergies=document.getElementById('cAllergy').value.trim();
  c.notes=document.getElementById('cNotes').value.trim();
  if (editingCustId) {
    const idx=db.customers.findIndex(x=>x.id===editingCustId);
    saveCache(); closeModal('custModal'); renderCustomers();
    const ok = await ensureToken();
    if (ok && accessToken) {
      setSync('syncing','שומר...');
      try {
        // רק השדות שנערכים בחלון (שם, טלפון, כתובת, אלרגיות, הערות) — "הזמנה אחרונה" ואישור העדכונים לא נדרסים.
        const row = await rowOf('Customers', c.id, idx);
        if (row < 0) { await rowGone('הלקוח'); return; }
        await writeCells('Customers', row, { B: c.name, C: c.phone, D: c.address, E: c.allergies, F: c.notes });
        setSync('ok','מסונכרן'); toast('עודכן','ok');
      } catch(e){ console.error(e); setSync('err','שגיאת שמירה'); alert('פרטי הלקוח לא נשמרו בגיליון (' + gErr(e) + '). נסי שוב.'); }
    }
    else needRelogin('השינוי בלקוח');
  } else {
    db.customers.push(c);
    saveCache(); closeModal('custModal'); renderCustomers();
    const ok = await ensureToken();
    if (ok && accessToken) { setSync('syncing','שומר...'); try{ await ensureGapi(); await appendRow('Customers', custToRow(c)); setSync('ok','מסונכרן'); toast('נשמר','ok'); }catch(e){ console.error(e); setSync('err','שגיאת שמירה'); alert('הלקוח לא נשמר בגיליון (' + gErr(e) + '). נסי שוב.'); } }
    else needRelogin('הלקוח החדש');
  }
}

/* ============ CALENDAR ============ */
function calNav(d) { if(d===0) calCursor=new Date(); else calCursor.setDate(calCursor.getDate()+d*7); renderCalendar(); }
function renderCalendar() {
  const start = new Date(calCursor); start.setDate(start.getDate() - start.getDay());
  const days = ['א׳','ב׳','ג׳','ד׳','ה׳','ו׳','ש׳'];
  document.getElementById('calLabel').textContent = `${start.toLocaleDateString('he')} - ${addDays(start,6).toLocaleDateString('he')}`;
  let html = '';
  for (let i=0;i<7;i++) {
    const d=addDays(start,i), ds=isoDate(d), today=ds===todayStr();
    const ords = db.orders.filter(o=>o.date===ds);
    html += `<div class="cal-day ${today?'today':''} ${i===5?'fri':''}"><div class="dt">${days[i]} · ${d.getDate()}/${d.getMonth()+1}</div>${ords.map(o=>`<div class="cal-item" onclick="showOrder('${o.id}')"><div class="name">${o.time?'🕒 '+esc(o.time)+' · ':''}${esc(o.name)}</div><div class="info">${esc(o.items.slice(0,30))}${o.items.length>30?'...':''}</div></div>`).join('')}</div>`;
  }
  document.getElementById('calGrid').innerHTML = html;
}

/* ============ NEW ORDER ============ */
let _savingOrder = false;
// אותם ערכים כמו באתר ובקוד השרת (Code.gs) — לשנות יחד.
const DELIVERY_FEE = 10, DELIVERY_FREE_FROM = 150, DELIVERY_ITEM_NAME = 'משלוח באופקים';
// המחיר שהלקוח משלם: מחיר מבצע כשהוא קיים ונמוך מהמחיר הרגיל (אותו כלל כמו serverPrice_ ב-Code.gs).
function prodPrice(p) {
  const list = parseFloat(p && p.price) || 0, sale = parseFloat(p && p.salePrice) || 0;
  return (sale > 0 && sale < list) ? sale : list;
}
async function saveNewOrder() {
  const name=document.getElementById('oName').value.trim();
  const phoneRaw=document.getElementById('oPhone').value.trim();
  const phone=normalizeIlMobile(phoneRaw)||phoneRaw;
  if(phoneRaw&&!normalizeIlMobile(phoneRaw)){toast('טלפון נייד ישראלי לא תקין (05X-XXXXXXX)','err');return;}
  // structured picked items — snapshot now (the form is cleared before the async save/decrement)
  const picked=pickedItems.filter(it=>(parseInt(it.qty)||0)>0).map(x=>({...x}));
  const items=pickedItemsText();
  const date=document.getElementById('oDate').value;
  if (!name||!phone||!picked.length||!date) { toast('שדות חובה חסרים — בחר לפחות פריט אחד','err'); return; }
  // block over-selling: סך כל השורות של אותו מוצר/טעם לא עובר את המלאי (קודם נבדקה כל שורה לבד)
  const want={};
  picked.forEach(it=>{ const k=it.id+'|'+(it.flavor||''); want[k]=(want[k]||0)+(parseInt(it.qty)||0); });
  const over=picked.filter(it=>{const p=(db.products||[]).find(x=>x.id===it.id);return p && want[it.id+'|'+(it.flavor||'')]>availForProduct(p,it.flavor);});
  if (over.length){ toast('מעל המלאי: '+Array.from(new Set(over.map(it=>it.name))).join(', '),'err'); return; }
  if (_savingOrder) return;
  const ful=document.getElementById('oFulfill').value;
  const address=document.getElementById('oAddress').value.trim();
  // סכום ופירוט מדויקים לפי המחירון ברגע ההזמנה — אותו מבנה שהאתר שומר (total + itemsJSON), כדי שהדשבורד
  // והקבלה לא ינחשו מחיר מתוך הטקסט. שורת משלוח באותו כלל כמו באתר: 10 ₪, חינם מ-150 ₪.
  const lines=picked.map(it=>{ const p=(db.products||[]).find(x=>x.id===it.id)||{}; return {id:it.id,name:it.name,flavor:it.flavor||'',qty:parseInt(it.qty)||0,price:prodPrice(p)}; });
  const priced=lines.every(l=>l.price>0);
  let total=lines.reduce((s,l)=>s+l.price*l.qty,0);
  if (priced && ful==='delivery' && total>0 && total<DELIVERY_FREE_FROM) { lines.push({id:'delivery',name:DELIVERY_ITEM_NAME,flavor:'',qty:1,price:DELIVERY_FEE}); total+=DELIVERY_FEE; }
  // find or create customer
  const existing = db.customers.find(x=>x.phone===phone);
  const c = existing || {id:uid('c'),name,phone,address,allergies:'',notes:'',createdAt:new Date().toISOString(),lastOrder:date};
  const o = {id:uid('o'),customerId:c.id,name,phone,address,fulfillment:ful,date,items,notes:document.getElementById('oNotes').value.trim(),status:'new',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),paid:false,paymentMethod:'',total:priced?String(total):'',receiptUrl:''};
  // הטופס נשאר מלא עד שההזמנה באמת נשמרה בגיליון. קודם הוא התרוקן מיד, וכשהשמירה נכשלה ההזמנה
  // נראתה בלוח ונעלמה בסנכרון הבא.
  const ok = await ensureToken();
  if (!ok || !accessToken) { needRelogin('ההזמנה'); return; }
  let saved = false;
  _savingOrder = true;
  setSync('syncing','שומר...');
  try {
    await ensureGapi();
    if (!existing) await appendRow('Customers', custToRow(c));
    else {
      const row = await rowOf('Customers', c.id, db.customers.indexOf(existing));
      if (row > 0) await writeCells('Customers', row, { H: date });   // רק "הזמנה אחרונה"
    }
    // מחיר שלא ידוע (מוצר בלי מחיר) — לא כותבים סכום, והחישוב נשאר כמו בהזמנות ישנות.
    await appendRow('Orders', priced ? orderToRow(o).concat([String(total), JSON.stringify(lines)]) : orderToRow(o));
    saved = true;
  } catch(e){ console.error(e); setSync('err','שגיאת שמירה'); alert('ההזמנה לא נשמרה בגיליון (' + gErr(e) + ').\nהטופס נשאר מלא — בדקי חיבור ולחצי שוב על שמירה.'); }
  finally { _savingOrder = false; }
  if (saved) {
    if (!existing) db.customers.push(c); else existing.lastOrder = date;
    db.orders.push(o);
    saveCache(); clearOrderForm(); renderAll(); switchTab('orders');
    setSync('ok','מסונכרן'); toast('הזמנה נשמרה ✓','ok');
  }
  // Decrement inventory ONLY if the order actually saved to the sheet — otherwise
  // stock would drop for an order that doesn't exist.
  if (saved) {
    try {
      const dec = await decrementPickedItems(picked);
      if (dec.length) {
        const summary = dec.map(d => `${d.name} −${d.qty} (נשאר ${d.remaining})`).join(' · ');
        toast('עודכן מלאי: ' + summary, 'ok');
      }
    } catch(e) { console.error('decrement failed', e); }
  }
}

function clearOrderForm() {
  ['oName','oPhone','oItems','oDate','oAddress','oNotes','waPaste','itemSearch'].forEach(i=>{const el=document.getElementById(i); if(el)el.value='';});
  document.getElementById('oFulfill').value='pickup';
  document.getElementById('addrField').style.display='none';
  pickedItems = []; renderPickedItems(); hideItemResults();
}

/* ============ ITEM PICKER — sharp & deterministic (select from catalog, no parsing/guessing) ============ */
let pickedItems = []; // [{id, name, flavor, qty, unit}]

function availForProduct(p, flavor) {
  if (!p) return 0;
  if (flavor) { const f = parseFlavors(p.flavors, p.qty).find(x => x.name === flavor); return f ? f.qty : 0; }
  return parseInt(p.qty) || 0;
}
function renderItemResults() {
  const box = document.getElementById('itemResults'); if (!box) return;
  const q = (document.getElementById('itemSearch').value || '').trim().toLowerCase();
  const list = (db.products || []).filter(p => p.name && p.id !== '__settings__' && (!q || p.name.toLowerCase().includes(q)))
    .sort((a,b) => (a.sortOrder||100)-(b.sortOrder||100)).slice(0, 30);
  if (!list.length) { box.style.display='none'; return; }
  box.innerHTML = list.map(p => {
    const stock = parseInt(p.qty)||0, low = stock <= 0;
    return `<div onmousedown="addPickedItem('${esc(p.id)}')" style="padding:9px 12px;cursor:pointer;border-bottom:1px solid #f3eadf;display:flex;justify-content:space-between;gap:10px${low?';opacity:.55':''}" onmouseover="this.style.background='#faf3e8'" onmouseout="this.style.background='#fff'"><span>${esc(p.name)}</span><span style="color:${low?'var(--err)':'var(--mute)'};font-size:.85rem;white-space:nowrap">${low?'אזל':'נשאר '+stock}</span></div>`;
  }).join('');
  box.style.display='block';
}
function hideItemResults(){ const b=document.getElementById('itemResults'); if(b)b.style.display='none'; }
function addPickedItem(id) {
  const p = (db.products||[]).find(x => x.id === id); if (!p) return;
  const flavors = parseFlavors(p.flavors, p.qty);
  pickedItems.push({ id:p.id, name:p.name, flavor: flavors.length ? flavors[0].name : '', qty: Math.max(1, parseInt(p.minOrder)||1), unit:p.unit||'' });
  document.getElementById('itemSearch').value=''; hideItemResults(); renderPickedItems();
}
function removePickedItem(i){ pickedItems.splice(i,1); renderPickedItems(); }
function updatePickedQty(i,v){ pickedItems[i].qty = Math.max(0, parseInt(v)||0); renderPickedItems(); }
function updatePickedFlavor(i,v){ pickedItems[i].flavor = v; renderPickedItems(); }
function pickedItemsText(){ return pickedItems.filter(it=>(parseInt(it.qty)||0)>0).map(it => `${it.name}${it.flavor?' ('+it.flavor+')':''} ×${it.qty}`).join(', '); }
function syncItemsField(){ const t=document.getElementById('oItems'); if(t) t.value = pickedItemsText(); }
function renderPickedItems() {
  const box = document.getElementById('pickedItems'); if (!box) return;
  if (!pickedItems.length) { box.innerHTML='<div style="color:var(--mute);font-size:.88rem;padding:4px 2px">לא נבחרו פריטים עדיין</div>'; syncItemsField(); return; }
  box.innerHTML = pickedItems.map((it,i) => {
    const p = (db.products||[]).find(x=>x.id===it.id) || {};
    const flavors = parseFlavors(p.flavors, p.qty);
    const avail = availForProduct(p, it.flavor), over = it.qty > avail;
    const flavorSel = flavors.length ? `<select onchange="updatePickedFlavor(${i},this.value)" style="padding:6px;border:1px solid var(--bd);border-radius:6px">${flavors.map(f=>`<option value="${esc(f.name)}" ${f.name===it.flavor?'selected':''}>${esc(f.name)} (${f.qty})</option>`).join('')}</select>` : '';
    return `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:#faf6ef;border:1px solid ${over?'var(--err)':'#eaddc9'};border-radius:8px;padding:8px 10px"><span style="flex:1;min-width:110px;font-weight:600">${esc(it.name)}</span>${flavorSel}<input type="number" min="0" value="${it.qty}" onchange="updatePickedQty(${i},this.value)" style="width:68px;padding:6px;border:1px solid var(--bd);border-radius:6px;text-align:center"><span style="font-size:.8rem;color:${over?'var(--err)':'var(--mute)'};white-space:nowrap">${over?'⚠ מעל המלאי ('+avail+')':'נשאר '+avail}</span><button class="btn btn-s" onclick="removePickedItem(${i})" style="padding:4px 10px">✕</button></div>`;
  }).join('');
  syncItemsField();
}

// exact, deterministic stock decrement — matches by product id (never guesses from text)
async function decrementPickedItems(picked) {
  const decremented = []; const touched = new Set();
  (picked||[]).forEach(it => {
    const qty = parseInt(it.qty)||0; if (qty<=0) return;
    const p = (db.products||[]).find(x => x.id === it.id); if (!p) return;
    const flavors = parseFlavors(p.flavors, p.qty);
    if (flavors.length && it.flavor) {
      const f = flavors.find(x => x.name === it.flavor); if (!f) return;
      f.qty = Math.max(0, f.qty - qty);
      p.flavors = serializeFlavors(flavors); p.qty = flavorsTotalQty(flavors);
      decremented.push({ name:`${p.name} (${it.flavor})`, qty, remaining:f.qty });
    } else {
      p.qty = Math.max(0, (parseInt(p.qty)||0) - qty);
      decremented.push({ name:p.name, qty, remaining:p.qty });
    }
    p.updatedAt = new Date().toISOString(); touched.add(p.id);
  });
  if (!decremented.length) return [];
  saveCache(); renderProducts();
  await Promise.all(Array.from(touched).map(id => { const p=db.products.find(x=>x.id===id); return p?persistProductRow(p):null; }));
  return decremented;
}

// Parse a pasted order message into the CUSTOMER fields only.
// The website (index.html buildMsg) emits a fixed, labelled format whose customer
// block sits after a "----------" separator, so we parse by exact label — never by
// guessing. A field is filled ONLY when its label is found; otherwise it is left
// untouched (no invented values). Items are never parsed here — they are picked
// from the catalog. We report exactly what was recognised and what to complete by hand.
function parseWA() {
  const raw = document.getElementById('waPaste').value;
  if (!raw.trim()) return;

  // Customer details live after the "----------" separator the site emits.
  // Fall back to the whole text for free-form pastes that have no separator.
  const sep = raw.match(/\n-{3,}\s*\n/);
  const block = sep ? raw.slice(sep.index + sep[0].length) : raw;

  const grab = (re) => { const m = block.match(re); return m ? m[1].trim() : null; };
  const filled = [], missing = [];

  // Name — accepts the exact labels "שם:" / "שם מלא:" (never the item lines above).
  const name = grab(/^[ \t]*שם(?:\s+מלא)?\s*:\s*(.+)$/m);
  if (name) { document.getElementById('oName').value = name; filled.push('שם'); }
  else missing.push('שם');

  // Phone — prefer the labelled line; otherwise an unambiguous Israeli number anywhere.
  let phone = grab(/^[ \t]*(?:טלפון|נייד|טל['׳]?)\s*:\s*(.+)$/m);
  if (!phone) { const pm = raw.match(/0\d{1,2}[-\s]?\d{7,8}/); if (pm) phone = pm[0]; }
  const digits = phone ? phone.replace(/\D/g, '') : '';
  if (digits.length >= 9) { document.getElementById('oPhone').value = digits; filled.push('טלפון'); }
  else missing.push('טלפון');

  // Fulfillment — read from the totals lines in the FULL text (above the separator).
  // Line-anchored so the words "משלוח"/"איסוף" inside notes can never flip it.
  if (/^[ \t]*משלוח\s*:/m.test(raw)) { document.getElementById('oFulfill').value = 'delivery'; filled.push('משלוח'); }
  else if (/^[ \t]*איסוף\s*:/m.test(raw)) { document.getElementById('oFulfill').value = 'pickup'; filled.push('איסוף'); }

  // Address — present only for delivery; strip the exact ", אופקים" suffix the site appends.
  const addr = grab(/^[ \t]*כתובת\s*:\s*(.+)$/m);
  if (addr) {
    document.getElementById('oAddress').value = addr.replace(/[,]?\s*אופקים\s*$/, '').trim();
    document.getElementById('addrField').style.display = 'block';
    filled.push('כתובת');
  }

  // Date — the site emits ISO (YYYY-MM-DD). Also accept DD/MM/YYYY (Israeli order) → ISO.
  // Anything else is left empty rather than guessed.
  const dRaw = grab(/^[ \t]*תאריך(?:\s+מבוקש)?\s*:\s*(.+)$/m);
  if (dRaw) {
    let iso = null;
    if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(dRaw)) {
      const p = dRaw.split('-'); iso = `${p[0]}-${p[1].padStart(2, '0')}-${p[2].padStart(2, '0')}`;
    } else {
      const dm = dRaw.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{2,4})$/);
      if (dm) iso = `${dm[3].length === 2 ? '20' + dm[3] : dm[3]}-${dm[2].padStart(2, '0')}-${dm[1].padStart(2, '0')}`;
    }
    if (iso) { document.getElementById('oDate').value = iso; filled.push('תאריך'); }
    else missing.push('תאריך (פורמט לא מזוהה)');
  } else missing.push('תאריך');

  // Notes — don't overwrite anything the user already typed.
  const notes = grab(/^[ \t]*הערות\s*:\s*(.+)$/m);
  if (notes) { const nEl = document.getElementById('oNotes'); if (nEl && !nEl.value) { nEl.value = notes; filled.push('הערות'); } }

  // No silent gaps: say exactly what was recognised and what to fill by hand.
  let msg = filled.length ? ('פוענח: ' + filled.join(', ')) : 'לא זוהו פרטים מההודעה';
  if (missing.length) msg += ' · להשלים: ' + missing.join(', ');
  msg += ' · בחר פריטים מהקטלוג';
  toast(msg, filled.length ? 'ok' : 'err');
}

/* ============ PRICING ============ */
// Units are presented to the user as their natural label (גרם, ק"ג ...);
// pricing math always converts to a "base unit" — kg for mass, liter for volume,
// unit for count — so the price field always means "price per base unit".
const UNIT_OPTIONS = ['גרם','ק"ג','מ"ל','ליטר','יח׳'];
function normalizeUnit(s) {
  if (!s) return 'ק"ג';
  s = String(s).trim();
  if (/^(ק"ג|ק״ג|קג|kg)$/i.test(s)) return 'ק"ג';
  if (/^(גרם|גר|gram|g)$/i.test(s)) return 'גרם';
  if (/^(ליטר|ל'?|liter|litre|l)$/i.test(s)) return 'ליטר';
  if (/^(מ"ל|מ״ל|מל|ml)$/i.test(s)) return 'מ"ל';
  if (/^(יח'?|יח׳|יחידה|unit|pc|pcs)$/i.test(s)) return 'יח׳';
  return 'ק"ג';
}
function unitToBase(u) {
  // Multiply qty by this to convert into the base unit price refers to.
  switch (u) {
    case 'גרם': return 0.001;
    case 'ק"ג': return 1;
    case 'מ"ל': return 0.001;
    case 'ליטר': return 1;
    case 'יח׳': return 1;
  }
  return 1;
}
function unitBaseLabel(u) {
  if (u === 'גרם' || u === 'ק"ג') return 'ק"ג';
  if (u === 'מ"ל' || u === 'ליטר') return 'ליטר';
  return 'יח׳';
}
function fmtCost(c) {
  if (!c) return '₪0';
  if (c < 0.01) return '₪' + c.toFixed(4);
  if (c < 1)    return '₪' + c.toFixed(3);
  return '₪' + c.toFixed(2);
}

// === OVERHEAD BREAKDOWN ===
// Total overhead % is the sum of 4 named categories so the user can see
// what each part is and tune them independently.
function computeOverTotal() {
  return ['ovGas','ovPack','ovMarket','ovOther'].reduce((s, id) => {
    return s + (parseFloat((document.getElementById(id) || {}).value) || 0);
  }, 0);
}
function updateOverTotal() {
  const total = computeOverTotal();
  const el = document.getElementById('ovTotal');
  if (el) el.textContent = total + '%';
  updatePricingRowsTotal();
}
// Serialise breakdown so we can round-trip it through the existing `over`
// column in the Recipes sheet without a schema change.
function serializeOverbreakdown() {
  return 'gas:'  + (document.getElementById('ovGas')   .value || 0) +
         '|pack:'+ (document.getElementById('ovPack')  .value || 0) +
         '|market:'+(document.getElementById('ovMarket').value || 0) +
         '|other:'+(document.getElementById('ovOther') .value || 0);
}
function parseOverbreakdown(s) {
  s = String(s || '');
  const def = {gas:3, pack:5, market:0, other:7};
  if (!s) return def;
  if (s.indexOf(':') >= 0) {
    const obj = {gas:0, pack:0, market:0, other:0};
    s.split('|').forEach(p => {
      const [k, v] = p.split(':');
      if (k in obj) obj[k] = parseFloat(v) || 0;
    });
    return obj;
  }
  // Legacy: a single number — keep it as "other" so the total preserves.
  return {gas:0, pack:0, market:0, other: parseFloat(s) || 0};
}
function applyOverbreakdown(breakdown) {
  document.getElementById('ovGas').value    = breakdown.gas;
  document.getElementById('ovPack').value   = breakdown.pack;
  document.getElementById('ovMarket').value = breakdown.market;
  document.getElementById('ovOther').value  = breakdown.other;
  updateOverTotal();
}

// Cost = (used / bought) × bought_price, with both qty's converted to the
// same base unit (kg / liter / unit). Works whether you bought a 1kg bag and
// use 200g, or bought 200g and use all of it.
function rowCostBoughtUsed(ing) {
  const usedBase   = (parseFloat(ing.q)  || 0) * unitToBase(ing.u);
  const boughtBase = (parseFloat(ing.bq) || 0) * unitToBase(ing.bu);
  if (!boughtBase) return 0;
  return (usedBase / boughtBase) * (parseFloat(ing.bp) || 0);
}

// Bring any stored ingredient — old shape {n,q,u,p} or new shape — into the
// new {n, bq, bu, bp, q, u} form. Legacy `p` is treated as "price per base
// unit" (the previous meaning), which the conversion reproduces faithfully.
function normalizeIngr(ing) {
  ing = ing || {};
  if (ing.bp !== undefined || ing.bq !== undefined || ing.bu !== undefined) {
    return {
      n:  ing.n || '',
      bq: parseFloat(ing.bq) || 1,
      bu: normalizeUnit(ing.bu),
      bp: parseFloat(ing.bp) || 0,
      q:  parseFloat(ing.q) || 0,
      u:  normalizeUnit(ing.u)
    };
  }
  const u = normalizeUnit(ing.u);
  return {
    n:  ing.n || '',
    bq: 1,
    bu: unitBaseLabel(u), // ק"ג / ליטר / יח׳
    bp: parseFloat(ing.p) || 0,
    q:  parseFloat(ing.q) || 0,
    u:  u
  };
}

function addIngrRow(prefill) {
  const ing = normalizeIngr(prefill);
  const div = document.createElement('div');
  div.className = 'pricing-row';
  const opts = (sel) => UNIT_OPTIONS.map(u => `<option value="${esc(u)}" ${u===sel?'selected':''}>${u}</option>`).join('');
  div.innerHTML = `
    <input placeholder="מצרך" class="ingr-name" value="${esc(ing.n)}">
    <input type="number" placeholder="כמות" step="0.01" min="0" class="ingr-bq" value="${ing.bq||''}" title="כמה קניתי באריזה">
    <select class="ingr-bu" title="יחידת המידה של האריזה">${opts(ing.bu)}</select>
    <input type="number" placeholder="₪" step="0.01" min="0" class="ingr-bp" value="${ing.bp||''}" title="כמה שילמתי על האריזה הזאת">
    <input type="number" placeholder="כמות" step="0.01" min="0" class="ingr-q" value="${ing.q||''}" title="כמה משתמשים במתכון הזה">
    <select class="ingr-u" title="יחידת מידה במתכון">${opts(ing.u)}</select>
    <div class="ingr-cost">—</div>
    <button class="btn btn-d" style="padding:6px 10px" onclick="this.parentElement.remove();updatePricingRowsTotal()" title="הסר">✕</button>`;
  document.getElementById('ingrList').appendChild(div);
  div.querySelectorAll('input,select').forEach(el => {
    el.addEventListener('input',  () => updatePricingRow(div));
    el.addEventListener('change', () => updatePricingRow(div));
  });
  updatePricingRow(div);
}

function readIngrRow(div) {
  return {
    n:  div.querySelector('.ingr-name').value.trim(),
    bq: parseFloat(div.querySelector('.ingr-bq').value) || 0,
    bu: div.querySelector('.ingr-bu').value,
    bp: parseFloat(div.querySelector('.ingr-bp').value) || 0,
    q:  parseFloat(div.querySelector('.ingr-q').value) || 0,
    u:  div.querySelector('.ingr-u').value
  };
}

function updatePricingRow(div) {
  const ing = readIngrRow(div);
  const c = rowCostBoughtUsed(ing);
  div.querySelector('.ingr-cost').textContent = (ing.bq && ing.bp && ing.q) ? fmtCost(c) : '—';
  updatePricingRowsTotal();
}

function updatePricingRowsTotal() {
  // Recompute the summary block live if it's already showing
  if (document.getElementById('prSummary').innerHTML.trim()) calcPricing();
}

function clearPricing(){
  document.getElementById('ingrList').innerHTML='';
  for(let i=0;i<5;i++)addIngrRow();
  document.getElementById('prSummary').innerHTML='';
  ['prName','prYield','prHours'].forEach(i=>document.getElementById(i).value=i==='prYield'?'30':i==='prHours'?'2':'');
  applyOverbreakdown({gas:3, pack:5, market:0, other:7});
}
function newRecipe(){
  const name = document.getElementById('prName').value.trim();
  if (name && !confirm('להתחיל מתכון חדש? כל מה שלא נשמר ב"'+name+'" יאבד.')) return;
  clearPricing();
  const sel = document.getElementById('recipeLoad');
  if (sel) sel.value = '';
  document.getElementById('prName').focus();
}
function calcPricing() {
  const rows=document.querySelectorAll('#ingrList .pricing-row');
  let ingredCost=0; const items=[];
  rows.forEach(r=>{
    const ing = readIngrRow(r);
    if (ing.n && ing.bq && ing.bp && ing.q) {
      const c = rowCostBoughtUsed(ing);
      ingredCost += c;
      items.push(Object.assign({c}, ing));
    }
  });
  const hours=parseFloat(document.getElementById('prHours').value)||0;
  const rate=parseFloat(document.getElementById('prRate').value)||0;
  const labor=hours*rate;
  const overPct=computeOverTotal();
  const overhead=(ingredCost+labor)*(overPct/100);
  const totalCost=ingredCost+labor+overhead;
  const mult=parseFloat(document.getElementById('prMult').value)||1;
  const sellPrice=totalCost*mult;
  const yld=parseFloat(document.getElementById('prYield').value)||1;
  const perUnit=sellPrice/yld;
  const profit=sellPrice-totalCost;
  document.getElementById('prSummary').innerHTML=`
    <div class="line"><span>מצרכים</span><span>₪${ingredCost.toFixed(2)}</span></div>
    <div class="line"><span>עבודה (${hours}ש׳ × ₪${rate})</span><span>₪${labor.toFixed(2)}</span></div>
    <div class="line"><span>תקורה (${overPct}%)</span><span>₪${overhead.toFixed(2)}</span></div>
    <div class="line"><span><strong>סה״כ עלות</strong></span><span><strong>₪${totalCost.toFixed(2)}</strong></span></div>
    <div class="line"><span>מכפיל רווח ×${mult}</span><span>+₪${profit.toFixed(2)}</span></div>
    <div class="line total"><span>מחיר מכירה (×${mult})</span><span>₪${sellPrice.toFixed(2)}</span></div>
    <div class="line"><span>מחיר ליחידה (תפוקה ${yld})</span><span><strong>₪${perUnit.toFixed(2)}</strong></span></div>
    <div class="line" style="color:var(--ok)"><span>רווח</span><span>₪${profit.toFixed(2)} (${sellPrice>0?(profit/sellPrice*100).toFixed(0):0}%)</span></div>`;
}

/* ============ EXPENSES ============ */
function showExpModal(){ editingExpId=null; document.getElementById('emTitle').textContent='הוצאה חדשה'; document.getElementById('eDate').value=todayStr(); ['eDesc','eAmt','eVendor'].forEach(i=>document.getElementById(i).value=''); document.getElementById('expModal').classList.add('show'); }
function editExp(id){ const e=db.expenses.find(x=>x.id===id); if(!e)return; editingExpId=id; document.getElementById('emTitle').textContent='עריכת הוצאה'; document.getElementById('eDate').value=e.date; document.getElementById('eCat').value=e.category; document.getElementById('eDesc').value=e.description; document.getElementById('eAmt').value=e.amount; document.getElementById('eVendor').value=e.vendor; document.getElementById('expModal').classList.add('show'); }
async function saveExp(){
  const amt=parseFloat(document.getElementById('eAmt').value);
  if(!amt||amt<=0){toast('סכום לא תקין','err');return;}
  const e = editingExpId ? db.expenses.find(x=>x.id===editingExpId) : {id:uid('e')};
  e.date=document.getElementById('eDate').value;
  e.category=document.getElementById('eCat').value;
  e.description=document.getElementById('eDesc').value.trim();
  e.amount=amt;
  e.vendor=document.getElementById('eVendor').value.trim();
  // ההתחברות נבדקת באמת (קודם נבדק רק שיש אישור, גם אם פג), וכישלון מקבל התראה — לא נעלם בשקט.
  const isEdit = !!editingExpId;
  const idx = isEdit ? db.expenses.findIndex(x=>x.id===editingExpId) : -1;
  if (!isEdit) db.expenses.push(e);
  saveCache(); closeModal('expModal'); renderExpenses();
  const ok = await ensureToken();
  if (!ok || !accessToken) { needRelogin('ההוצאה'); return; }
  setSync('syncing','שומר...');
  try {
    await ensureGapi();
    if (isEdit) { if (!(await updateRowById('Expenses', e.id, idx, expToRow(e)))) { await rowGone('ההוצאה'); return; } }
    else await appendRow('Expenses', expToRow(e));
    setSync('ok','מסונכרן'); toast(isEdit ? 'עודכן' : 'נשמר','ok');
  } catch(err){ console.error(err); setSync('err','שגיאת שמירה'); alert('ההוצאה לא נשמרה בגיליון (' + gErr(err) + '). נסי שוב.'); }
}
async function deleteExp(id){
  if(!confirm('למחוק?'))return;
  const idx=db.expenses.findIndex(x=>x.id===id);
  if (idx<0) return;
  const ok = await ensureToken();
  if (!ok || !accessToken) { needRelogin('המחיקה'); return; }
  try {
    await ensureGapi();
    await deleteRowById('Expenses', id, idx);   // איתור לפי מזהה; מהמסך יורדת רק אחרי שנמחקה מהגיליון
    const li = db.expenses.findIndex(x=>x.id===id);
    if (li >= 0) db.expenses.splice(li,1);
    saveCache(); renderExpenses(); toast('נמחק','ok');
  } catch(e){ console.error(e); alert('המחיקה נכשלה (' + gErr(e) + '). נסי שוב.'); }
}
function renderExpenses(){
  const today=todayStr(), thisMo=today.slice(0,7);
  const lastMo=ymLocal(new Date(+today.slice(0,4), +today.slice(5,7)-2, 1));
  const yr=today.slice(0,4);
  const thisSum=db.expenses.filter(e=>e.date&&e.date.startsWith(thisMo)).reduce((s,e)=>s+e.amount,0);
  const lastSum=db.expenses.filter(e=>e.date&&e.date.startsWith(lastMo)).reduce((s,e)=>s+e.amount,0);
  const yrSum=db.expenses.filter(e=>e.date&&e.date.startsWith(yr)).reduce((s,e)=>s+e.amount,0);
  document.getElementById('expThis').textContent='₪'+Math.round(thisSum);
  document.getElementById('expLast').textContent='₪'+Math.round(lastSum);
  document.getElementById('expYear').textContent='₪'+Math.round(yrSum);
  const list=[...db.expenses].sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  if(!list.length){document.getElementById('expList').innerHTML='<div style="text-align:center;padding:40px;color:var(--mute)">אין הוצאות עדיין</div>';return;}
  document.getElementById('expList').innerHTML=`<table><thead><tr><th>תאריך</th><th>קטגוריה</th><th>תיאור</th><th>ספק</th><th>סכום</th><th></th></tr></thead><tbody>${list.map(e=>`<tr><td>${esc(e.date)}</td><td><span class="tag confirmed">${esc(e.category)}</span></td><td>${esc(e.description||'-')}</td><td>${esc(e.vendor||'-')}</td><td><strong>₪${e.amount.toFixed(2)}</strong></td><td class="row-actions"><button class="btn btn-s" style="padding:4px 10px;font-size:12px" onclick="editExp('${e.id}')">✎</button><button class="btn btn-d" style="padding:4px 10px;font-size:12px" onclick="deleteExp('${e.id}')">🗑</button></td></tr>`).join('')}</tbody></table>`;
}

/* ============ PRODUCTS ============ */
function renderProducts() {
  const el = document.getElementById('prodList');
  if (!el) return;
  // The hidden "__settings__" row carries order-availability settings to the
  // public site (so it needs no Apps Script deploy); never show it as a product.
  const list = (db.products||[]).filter(p=>p.id!=='__settings__').sort((a,b)=>(a.sortOrder||100)-(b.sortOrder||100));
  if (!list.length) {
    el.innerHTML = '<div style="text-align:center;padding:40px;color:var(--mute)">אין מוצרים עדיין. לחצי "➕ מוצר חדש".</div>';
    return;
  }
  el.innerHTML = '<table><thead><tr>'
    + '<th style="width:60px">פעיל</th>'
    + '<th style="width:60px">תמונה</th>'
    + '<th>שם</th>'
    + '<th style="width:80px">מחיר</th>'
    + '<th style="width:160px">כמות זמינה</th>'
    + '<th style="width:80px">כשרות</th>'
    + '<th style="width:120px">פעולות</th>'
    + '</tr></thead><tbody>'
    + list.map(p => {
        const flavors = parseFlavors(p.flavors, p.qty);
        const hasFlavors = flavors.length > 0;
        const totalQty = hasFlavors ? flavorsTotalQty(flavors) : p.qty;
        const lowStock = p.published && totalQty>0 && totalQty<=3;
        const outOfStock = p.published && totalQty<=0;
        const qtyStyle = outOfStock ? 'color:var(--err);font-weight:700' : (lowStock ? 'color:var(--warn);font-weight:700' : '');
        const imgCell = p.img
          ? `<img src="${esc(adminImgSrc(p.img))}" alt="" style="width:46px;height:46px;border-radius:6px;object-fit:cover;border:1px solid var(--bd)" onerror="this.style.display='none'">`
          : '<span style="color:var(--mute);font-size:11px">—</span>';
        const kosherTag = p.kosher
          ? `<span class="tag ${p.kosher==='חלבי'?'baking':'ready'}">${esc(p.kosher)}</span>`
          : '<span style="color:var(--mute);font-size:11px">—</span>';
        const stockBadge = outOfStock ? ' · אזל ✖' : (lowStock ? ' · עומד להיגמר ⚠' : '');
        const subtitle = hasFlavors
          ? esc(p.unit||'') + ' · ' + flavors.length + ' טעמים'
          : esc(p.unit||'');
        let qtyCell;
        if (hasFlavors) {
          // For products with flavors, show ± per flavor inline
          qtyCell = `<div style="display:flex;flex-direction:column;gap:4px">
            ${flavors.map((f, i) => {
              const fQtyStyle = f.qty<=0 ? 'color:var(--err);font-weight:600' : (f.qty<=3 ? 'color:var(--warn);font-weight:600' : '');
              return `<div style="display:grid;grid-template-columns:1fr 24px 50px 24px;gap:4px;align-items:center">
                <span style="font-size:12px;color:var(--ink2);text-align:start;padding-inline-start:4px">${esc(f.name)}</span>
                <button class="btn btn-d" style="padding:2px 0;font-size:12px" onclick="adjustFlavorQty('${esc(p.id)}', ${i}, -1)" title="−1">−</button>
                <input type="number" value="${f.qty}" min="0" onchange="setFlavorQty('${esc(p.id)}', ${i}, this.value)" style="padding:2px 4px;border:1px solid var(--bd);border-radius:4px;text-align:center;font-size:12px;${fQtyStyle}">
                <button class="btn btn-ok" style="padding:2px 0;font-size:12px" onclick="adjustFlavorQty('${esc(p.id)}', ${i}, 1)" title="+1">+</button>
              </div>`;
            }).join('')}
            <div style="font-size:11px;color:var(--mute);text-align:center;border-top:1px dashed var(--bd);padding-top:3px;margin-top:2px;${qtyStyle}">סה״כ: ${totalQty}${stockBadge}</div>
          </div>`;
        } else {
          qtyCell = `
            <div style="display:flex;align-items:center;gap:4px">
              <button class="btn btn-d" style="padding:4px 8px;font-size:13px" onclick="adjustQty('${esc(p.id)}', -1)" title="הורדה ב-1">−</button>
              <input type="number" value="${p.qty}" min="0" onchange="setQtyDirect('${esc(p.id)}', this.value)" style="width:60px;padding:4px 6px;border:1px solid var(--bd);border-radius:6px;text-align:center;${qtyStyle}">
              <button class="btn btn-ok" style="padding:4px 8px;font-size:13px" onclick="adjustQty('${esc(p.id)}', 1)" title="הוספה ב-1">+</button>
            </div>
            <div style="font-size:11px;color:var(--mute);margin-top:2px;text-align:center">${stockBadge}</div>`;
        }
        return `<tr>
          <td><label style="display:inline-flex;align-items:center;cursor:pointer" title="הצג/הסתר באתר">
            <input type="checkbox" ${p.published?'checked':''} onchange="togglePublish('${esc(p.id)}', this.checked)" style="width:20px;height:20px;cursor:pointer">
          </label></td>
          <td>${imgCell}</td>
          <td><div style="font-weight:600">${esc(p.name)}${waitBadge(p.id)}</div><div style="font-size:11px;color:var(--mute)">${subtitle}</div></td>
          <td><strong>₪${p.price}</strong></td>
          <td>${qtyCell}</td>
          <td>${kosherTag}</td>
          <td class="row-actions">
            <button class="btn btn-s" style="padding:4px 10px;font-size:12px" onclick="editProduct('${esc(p.id)}')">✎ ערוך</button>
          </td>
        </tr>`;
      }).join('')
    + '</tbody></table>';
}

function showProductModal() {
  editingProdId = null;
  document.getElementById('pmTitle').textContent = 'מוצר חדש';
  document.getElementById('pmDelBtn').style.display = 'none';
  ['pName','pPrice','pSalePrice','pUnit','pDesc','pImg'].forEach(i => document.getElementById(i).value = '');
  document.getElementById('pQty').value = 0;
  document.getElementById('pSort').value = 100;
  document.getElementById('pMinOrder').value = '';
  document.getElementById('pKosher').value = '';
  document.getElementById('pPublished').checked = true;
  document.getElementById('pImgFile').value = '';
  document.getElementById('pImgStatus').textContent = '';
  updateImagePreview('');
  setFlavorRows([]);
  document.getElementById('prodModal').classList.add('show');
}
function editProduct(id) {
  const p = (db.products||[]).find(x => x.id === id); if (!p) return;
  editingProdId = id;
  document.getElementById('pmTitle').textContent = 'עריכת ' + p.name;
  document.getElementById('pmDelBtn').style.display = 'inline-flex';
  document.getElementById('pName').value = p.name;
  document.getElementById('pPrice').value = p.price;
  document.getElementById('pUnit').value = p.unit;
  document.getElementById('pQty').value = p.qty;
  document.getElementById('pKosher').value = p.kosher;
  document.getElementById('pSort').value = p.sortOrder;
  document.getElementById('pDesc').value = p.desc;
  document.getElementById('pImg').value = p.img;
  document.getElementById('pImgFile').value = '';
  document.getElementById('pImgStatus').textContent = '';
  updateImagePreview(p.img);
  setFlavorRows(parseFlavors(p.flavors, p.qty));
  document.getElementById('pMinOrder').value = p.minOrder || '';
  document.getElementById('pSalePrice').value = p.salePrice || '';
  document.getElementById('pPublished').checked = !!p.published;
  document.getElementById('prodModal').classList.add('show');
}

function setFlavorRows(arr) {
  const c = document.getElementById('pFlavorRows');
  c.innerHTML = '';
  (arr||[]).forEach(f => addFlavorRow(f.name, f.qty));
}
function addFlavorRow(name, qty) {
  const c = document.getElementById('pFlavorRows');
  const row = document.createElement('div');
  row.className = 'flavor-row';
  row.style.cssText = 'display:grid;grid-template-columns:1fr 90px auto;gap:8px;align-items:center';
  row.innerHTML = `
    <input class="fr-name" placeholder="שם הטעם" value="${esc(name||'')}" style="padding:8px 10px;border:1px solid var(--bd);border-radius:6px;background:#fff">
    <input class="fr-qty" type="number" min="0" placeholder="כמות" value="${qty!=null?qty:''}" style="padding:8px 10px;border:1px solid var(--bd);border-radius:6px;background:#fff;text-align:center">
    <button type="button" class="btn btn-d" style="padding:6px 10px;font-size:13px" onclick="this.parentElement.remove()">✕</button>`;
  c.appendChild(row);
}
function readFlavorsFromForm() {
  return Array.from(document.querySelectorAll('#pFlavorRows .flavor-row')).map(r => ({
    name: r.querySelector('.fr-name').value.trim(),
    qty:  Math.max(0, parseInt(r.querySelector('.fr-qty').value)||0)
  })).filter(f => f.name);
}

// === IMAGE UPLOAD ===
// Preferred path: upload via the Apps Script Web App to a shared Drive folder
// (no per-cell size limit, faster page loads, ~2 MB ceiling).
// Fallback: encode as base64 data URL — capped at Sheets' 50,000 char cell limit.
const WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbw2KPB_GWD7T4ylM9DiCKpimqWEx7oDyd4WoYwyzDCGw53t9_C-MivKQf4dYF036psjDg/exec';
const IMG_MAX_DIM_DRIVE = 1200;        // when we upload to Drive — keep more detail
const IMG_QUALITY_DRIVE = 0.85;
const IMG_MAX_DIM_BASE64 = 600;        // small fallback so it can fit in a cell
const IMG_MAX_DATAURL_CHARS = 45000;

// Admin page lives at /admin/, so relative paths like "images/maroc.jpg" need
// "../" to resolve against the site root. Data URLs and absolute URLs are kept as-is.
function adminImgSrc(src) {
  if (!src) return '';
  if (/^(https?:|data:|\/\/|\/)/.test(src)) return src;
  return '../' + src;
}

function updateImagePreview(src) {
  const el = document.getElementById('pImgPreview');
  const removeBtn = document.getElementById('pImgRemoveBtn');
  if (src && src.length > 0) {
    el.innerHTML = `<img src="${esc(adminImgSrc(src))}" style="width:100%;height:100%;object-fit:cover" onerror="this.style.display='none';this.parentElement.textContent='טעינה נכשלה'">`;
    if (removeBtn) removeBtn.style.display = 'inline-flex';
  } else {
    el.innerHTML = 'בלי תמונה';
    if (removeBtn) removeBtn.style.display = 'none';
  }
}
function clearImage() {
  document.getElementById('pImg').value = '';
  document.getElementById('pImgFile').value = '';
  document.getElementById('pImgStatus').textContent = '';
  updateImagePreview('');
}

async function handleImageUpload(file) {
  if (!file) return;
  const status = document.getElementById('pImgStatus');
  status.textContent = 'מעבד תמונה...';
  status.style.color = 'var(--mute)';
  try {
    if (file.size > 10 * 1024 * 1024) {
      status.textContent = 'הקובץ גדול מ-10MB, בחרי קובץ קטן יותר';
      status.style.color = 'var(--err)';
      return;
    }
    // 1) Try the Drive path — keeps the image high-quality and the cell tiny.
    if (WEBAPP_URL) {
      try {
        const big = await resizeToDataUrl(file, IMG_MAX_DIM_DRIVE, IMG_QUALITY_DRIVE);
        status.textContent = 'מעלה ל-Drive...';
        const resp = await fetch(WEBAPP_URL, {
          method: 'POST',
          headers: {'Content-Type': 'text/plain;charset=utf-8'},
          // token: the upload endpoint verifies the caller is a signed-in admin
          body: JSON.stringify({ action:'image_upload', token: accessToken, data: big, filename: file.name ? file.name.replace(/\.[^.]+$/, '') : ('carmel-' + Date.now()) })
        });
        const data = await resp.json();
        if (data && data.ok && data.url) {
          document.getElementById('pImg').value = data.url;
          updateImagePreview(data.url);
          const kb = Math.round(big.length * 0.75 / 1024);
          status.textContent = `הועלה ל-Drive ✓ (${kb} KB)`;
          status.style.color = 'var(--ok)';
          return;
        }
        // 'bad_data_url' / 'too_large' / etc. — fall through to base64
        console.warn('Drive upload returned', data);
      } catch (driveErr) {
        // Most common cause: Apps Script hasn't been re-deployed with image_upload yet
        console.warn('Drive upload failed, falling back to base64:', driveErr);
      }
    }
    // 2) Fallback: small base64 in the cell
    const dataUrl = await resizeImageToFit(file, IMG_MAX_DIM_BASE64);
    document.getElementById('pImg').value = dataUrl;
    updateImagePreview(dataUrl);
    const kb = Math.round(dataUrl.length * 0.75 / 1024);
    status.textContent = `נשמר בתא ✓ (${kb} KB) — Drive לא זמין כרגע`;
    status.style.color = 'var(--warn)';
  } catch (e) {
    console.error('image upload failed:', e);
    status.textContent = 'שגיאה בעיבוד התמונה: ' + (e.message||'');
    status.style.color = 'var(--err)';
  }
}

// Resize without the cell-size constraint — used before upload to Drive.
async function resizeToDataUrl(file, maxDim, quality) {
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('פורמט לא נתמך')); img.src = url; });
    let {width: w, height: h} = img;
    if (w > maxDim || h > maxDim) {
      const r = Math.min(maxDim / w, maxDim / h);
      w = Math.round(w * r); h = Math.round(h * r);
    }
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return c.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Resize an image to fit within maxDim and the Sheets cell char ceiling.
// Tries a ladder of (dimension × quality) combos until the data URL string
// length fits IMG_MAX_DATAURL_CHARS. Throws if nothing fits so the user gets
// a clear error rather than a silent save failure later.
async function resizeImageToFit(file, maxDim) {
  const img = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('פורמט לא נתמך')); img.src = url; });
    let {width: w, height: h} = img;
    if (w > maxDim || h > maxDim) {
      const r = Math.min(maxDim / w, maxDim / h);
      w = Math.round(w * r); h = Math.round(h * r);
    }
    const attempts = [
      {scale:1.0,  q:0.85},
      {scale:1.0,  q:0.75},
      {scale:1.0,  q:0.65},
      {scale:1.0,  q:0.55},
      {scale:0.8,  q:0.70},
      {scale:0.65, q:0.65},
      {scale:0.5,  q:0.60},
      {scale:0.4,  q:0.55}
    ];
    for (const a of attempts) {
      const sw = Math.max(64, Math.round(w * a.scale));
      const sh = Math.max(64, Math.round(h * a.scale));
      const c = document.createElement('canvas');
      c.width = sw; c.height = sh;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, sw, sh);
      ctx.drawImage(img, 0, 0, sw, sh);
      const dataUrl = c.toDataURL('image/jpeg', a.q);
      if (dataUrl.length <= IMG_MAX_DATAURL_CHARS) return dataUrl;
    }
    throw new Error('התמונה גדולה מדי גם אחרי דחיסה. נסי תמונה קטנה יותר או בפורמט אחר.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function saveProduct() {
  const name = document.getElementById('pName').value.trim();
  const price = parseFloat(document.getElementById('pPrice').value);
  if (!name) { toast('שם חובה','err'); return; }
  if (!(price>0)) { toast('מחיר לא תקין','err'); return; }
  const _sp = parseFloat(document.getElementById('pSalePrice').value)||0;
  if (_sp>0 && _sp>=price) { toast('מחיר המבצע צריך להיות נמוך מהמחיר הרגיל','err'); return; }
  const flavors = readFlavorsFromForm();
  const p = editingProdId
    ? db.products.find(x => x.id === editingProdId)
    : {id: uid('p')};
  p.name = name;
  p.price = price;
  p.unit = document.getElementById('pUnit').value.trim();
  p.kosher = document.getElementById('pKosher').value;
  p.sortOrder = parseInt(document.getElementById('pSort').value)||100;
  p.desc = document.getElementById('pDesc').value.trim();
  p.img = document.getElementById('pImg').value.trim();
  p.flavors = serializeFlavors(flavors);
  p.minOrder = parseInt(document.getElementById('pMinOrder').value)||0;
  // Auto-derive the note from minOrder so the user only has to fill one field.
  p.minNote = p.minOrder > 0 ? `* מינימום להזמנה ${p.minOrder} יח׳` : '';
  p.salePrice = parseFloat(document.getElementById('pSalePrice').value)||0;
  p.published = document.getElementById('pPublished').checked ? 1 : 0;
  // When flavors exist, total qty = sum of per-flavor qty (auto). Otherwise read from pQty input.
  p.qty = flavors.length
    ? flavorsTotalQty(flavors)
    : Math.max(0, parseInt(document.getElementById('pQty').value)||0);
  p.updatedAt = new Date().toISOString();
  if (editingProdId) {
    const idx = db.products.findIndex(x => x.id === editingProdId);
    saveCache(); closeModal('prodModal'); renderProducts();
    // אותו מסלול בטוח כמו עדכון מהיר: איתור לפי מזהה + שילוב עם מלאי שנמכר בינתיים.
    if (await persistProductRow(p, 'product-edit')) toast('עודכן','ok');
  } else {
    db.products.push(p);
    saveCache(); closeModal('prodModal'); renderProducts();
    const ok = await ensureToken();
    if (!ok || !accessToken) { needRelogin('המוצר החדש'); return; }
    setSync('syncing','שומר...');
    try { await ensureGapi(); await appendRow('Products', prodToRow(p)); _prodBase[p.id] = { qty: parseInt(p.qty)||0, flavors: p.flavors||'' }; pingCatalogSync('product-new'); setSync('ok','מסונכרן'); toast('נשמר','ok'); }
    catch(e){ console.error('saveProduct append failed:', e); setSync('err','שגיאת שמירה'); alert('המוצר לא נשמר בגיליון (' + gErr(e) + '). נסי שוב.'); }
  }
}

async function deleteProduct() {
  if (!editingProdId) return;
  const p = db.products.find(x => x.id === editingProdId);
  if (!p) return;
  if (!confirm(`למחוק את "${p.name}"? המוצר יוסר מהאתר ומהדשבורד.`)) return;
  const idx = db.products.findIndex(x => x.id === editingProdId);
  const pid = p.id;
  const ok = await ensureToken();
  if (!ok || !accessToken) { needRelogin('המחיקה'); return; }
  try {
    await ensureGapi();
    await deleteRowById('Products', pid, idx);   // איתור לפי מזהה; מהמסך יורד רק אחרי שנמחק מהגיליון
    const li = db.products.findIndex(x => x.id === pid);
    if (li >= 0) db.products.splice(li, 1);
    delete _prodBase[pid];
    saveCache(); closeModal('prodModal'); renderProducts();
    toast('נמחק','ok');
  } catch(e){ console.error(e); alert('המחיקה נכשלה (' + gErr(e) + '). המוצר לא נמחק — נסי שוב.'); }
}

async function togglePublish(id, val) {
  const p = db.products.find(x => x.id === id); if (!p) return;
  p.published = val ? 1 : 0;
  p.updatedAt = new Date().toISOString();
  saveCache(); renderProducts();
  await persistProductRow(p);
}
async function adjustQty(id, delta) {
  const p = db.products.find(x => x.id === id); if (!p) return;
  p.qty = Math.max(0, (parseInt(p.qty)||0) + delta);
  p.updatedAt = new Date().toISOString();
  saveCache(); renderProducts();
  await persistProductRow(p);
}
async function setQtyDirect(id, v) {
  const p = db.products.find(x => x.id === id); if (!p) return;
  p.qty = Math.max(0, parseInt(v)||0);
  p.updatedAt = new Date().toISOString();
  saveCache(); renderProducts();
  await persistProductRow(p);
}
async function adjustFlavorQty(id, flavorIdx, delta) {
  const p = db.products.find(x => x.id === id); if (!p) return;
  const flavors = parseFlavors(p.flavors, p.qty);
  if (!flavors[flavorIdx]) return;
  flavors[flavorIdx].qty = Math.max(0, (parseInt(flavors[flavorIdx].qty)||0) + delta);
  p.flavors = serializeFlavors(flavors);
  p.qty = flavorsTotalQty(flavors);
  p.updatedAt = new Date().toISOString();
  saveCache(); renderProducts();
  await persistProductRow(p);
}
async function setFlavorQty(id, flavorIdx, v) {
  const p = db.products.find(x => x.id === id); if (!p) return;
  const flavors = parseFlavors(p.flavors, p.qty);
  if (!flavors[flavorIdx]) return;
  flavors[flavorIdx].qty = Math.max(0, parseInt(v)||0);
  p.flavors = serializeFlavors(flavors);
  p.qty = flavorsTotalQty(flavors);
  p.updatedAt = new Date().toISOString();
  saveCache(); renderProducts();
  await persistProductRow(p);
}
// כתיבות מוצר רצות אחת אחרי השנייה (לחיצות מהירות על + / − לא עוקפות זו את זו). מחזיר true כשנשמר.
function persistProductRow(p, tag) {
  const run = () => _persistProductRow(p, tag);
  _prodQueue = _prodQueue.then(run, run);
  return _prodQueue;
}
async function _persistProductRow(p, tag) {
  const idx = db.products.findIndex(x => x.id === p.id);
  if (idx < 0) return false;
  const ok = await ensureToken();
  if (!ok || !accessToken) { needRelogin('השינוי במוצר'); return false; }
  setSync('syncing','שומר...');
  try {
    await ensureGapi();
    gapi.client.setToken({access_token: accessToken});
    const row = await rowOf('Products', p.id, idx);
    if (row < 0) { await rowGone('המוצר'); return false; }
    // המלאי העדכני בגיליון רגע לפני הכתיבה (F = כמות, M = טעמים) — כדי לא להחזיר מלאי שנמכר בינתיים באתר.
    const [qv, fv] = await Promise.all([readRange('Products!F' + row), readRange('Products!M' + row)]);
    const fresh = { qty: parseInt((qv[0] || [])[0]) || 0, flavors: String((fv[0] || [])[0] || '') };
    const m = mergeStock(_prodBase[p.id], { qty: parseInt(p.qty) || 0, flavors: p.flavors || '' }, fresh);
    const moved = m.qty !== (parseInt(p.qty) || 0) || m.flavors !== (p.flavors || '');
    p.qty = m.qty; p.flavors = m.flavors;
    await updateRow('Products', row, prodToRow(p));
    _prodBase[p.id] = { qty: p.qty, flavors: p.flavors || '' };
    pingCatalogSync(tag || 'product-quick'); setSync('ok','מסונכרן');
    if (moved) { saveCache(); renderProducts(); toast('המלאי עודכן לפי הזמנות שנכנסו בינתיים (' + p.name + ': ' + p.qty + ')', 'ok'); }
    return true;
  }
  catch(e){ console.error(e); setSync('err','שגיאת שמירה'); alert('השינוי במוצר לא נשמר בגיליון (' + gErr(e) + '). נסי שוב.'); return false; }
}

// Decrement product quantities based on parsed order items.
// Best-effort: matches by name prefix or aliases. For products with flavors, also tries
// to match a flavor name in the same line and decrement only that flavor.
// Returns array of {name, qty, remaining} actually decremented.
async function decrementProductsForOrder(o) {
  if (!o.items || !db.products.length) return [];
  const decremented = [];
  const touched = new Set(); // product ids whose row needs to be persisted once
  o.items.split(/[,\n]/).forEach(line => {
    const m = matchProductLine(line);
    if (!m) return;
    const flavors = parseFlavors(m.product.flavors, m.product.qty);
    if (flavors.length) {
      // Try to match a flavor name in the same line
      const matchedFlavor = flavors.find(f => f.name && line.includes(f.name));
      if (matchedFlavor) {
        matchedFlavor.qty = Math.max(0, matchedFlavor.qty - m.qty);
        m.product.flavors = serializeFlavors(flavors);
        m.product.qty = flavorsTotalQty(flavors);
        decremented.push({name:`${m.product.name} (${matchedFlavor.name})`, qty:m.qty, remaining:matchedFlavor.qty});
      } else {
        // No specific flavor — split decrement evenly across flavors with stock (best-effort)
        let remaining = m.qty;
        for (const f of flavors) {
          if (remaining <= 0) break;
          const take = Math.min(f.qty, remaining);
          f.qty -= take; remaining -= take;
        }
        m.product.flavors = serializeFlavors(flavors);
        m.product.qty = flavorsTotalQty(flavors);
        decremented.push({name:m.product.name+' (לא צוין טעם)', qty:m.qty, remaining:m.product.qty});
      }
    } else {
      m.product.qty = Math.max(0, (parseInt(m.product.qty)||0) - m.qty);
      decremented.push({name:m.product.name, qty:m.qty, remaining:m.product.qty});
    }
    m.product.updatedAt = new Date().toISOString();
    touched.add(m.product.id);
  });
  if (!decremented.length) return [];
  saveCache(); renderProducts();
  if (accessToken) {
    await Promise.all(Array.from(touched).map(id => {
      const p = db.products.find(x => x.id === id);
      return p ? persistProductRow(p) : null;
    }));
  }
  return decremented;
}

/* ============ P&L ============ */
function initMonthSelect(){
  const sel=document.getElementById('plMonth');
  const now=new Date(); const opts=[];
  for(let i=0;i<12;i++){
    const d=new Date(now.getFullYear(),now.getMonth()-i,1);
    const v=ymLocal(d);
    opts.push(`<option value="${v}">${d.toLocaleDateString('he',{year:'numeric',month:'long'})}</option>`);
  }
  sel.innerHTML=opts.join('');
}
function renderPL(){
  const mo=document.getElementById('plMonth').value||todayStr().slice(0,7);
  const ords=db.orders.filter(o=>o.date&&o.date.startsWith(mo));
  const exps=db.expenses.filter(e=>e.date&&e.date.startsWith(mo));
  const rev=ords.reduce((s,o)=>s+orderTotal(o),0);
  const expSum=exps.reduce((s,e)=>s+e.amount,0);
  const net=rev-expSum;
  document.getElementById('plRev').textContent='₪'+Math.round(rev);
  document.getElementById('plOrders').textContent=`${ords.length} הזמנות`;
  document.getElementById('plExp').textContent='₪'+Math.round(expSum);
  document.getElementById('plNet').textContent='₪'+Math.round(net);
  document.getElementById('plMargin').textContent = rev>0 ? `שולי רווח: ${((net/rev)*100).toFixed(1)}%` : '';
  document.getElementById('plOrderList').innerHTML = ords.length ?
    `<table><thead><tr><th>תאריך</th><th>לקוח</th><th>פריטים</th><th>סטטוס</th><th>סכום מוערך</th></tr></thead><tbody>${ords.map(o=>`<tr><td>${esc(o.date)}</td><td>${esc(o.name)}</td><td>${esc(o.items.slice(0,40))}...</td><td><span class="tag ${o.status}">${stLabel(o.status)}</span></td><td><strong>₪${orderTotal(o).toFixed(0)}</strong></td></tr>`).join('')}</tbody></table>`
    : '<div style="color:var(--mute);text-align:center;padding:20px">אין הזמנות</div>';
  // Expenses grouped by category
  const byCat={};
  exps.forEach(e=>{ byCat[e.category]=(byCat[e.category]||0)+e.amount; });
  document.getElementById('plExpList').innerHTML = Object.keys(byCat).length ?
    Object.entries(byCat).sort((a,b)=>b[1]-a[1]).map(([c,s])=>`<div style="display:flex;justify-content:space-between;padding:10px;border-bottom:1px solid #f0e0d0"><span><strong>${esc(c)}</strong></span><span>₪${s.toFixed(0)}</span></div>`).join('')
    : '<div style="color:var(--mute);text-align:center;padding:20px">אין הוצאות</div>';
}

/* ============ ANALYTICS ============ */
// Returns a predicate that keeps orders inside the selected range.
function anRangeFilter(){
  const sel = (document.getElementById('anRange')||{}).value || 'all';
  const today = todayStr();
  if (sel==='month'){ const mo = today.slice(0,7); return o => o.date && o.date.startsWith(mo); }
  if (sel==='30' || sel==='90'){ const from = addDaysStr(today, -parseInt(sel,10)); return o => o.date && o.date >= from; }
  return () => true;
}
// Dependency-free horizontal bars. items: [{label,value,sub?}]. opts: {money,unit,alt}.
function anBars(items, opts){
  opts = opts || {};
  if (!items || !items.length) return '<div class="an-empty">אין נתונים בטווח</div>';
  const max = Math.max.apply(null, items.map(i=>i.value).concat([1]));
  return items.map(i=>{
    const pct = Math.max(2, Math.round((i.value/max)*100));
    const val = opts.money ? '₪'+Math.round(i.value).toLocaleString('he-IL')
                           : (Math.round(i.value).toLocaleString('he-IL')+(opts.unit||''));
    const sub = i.sub ? ' <span style="color:var(--mute);font-weight:400;font-size:12px">'+esc(i.sub)+'</span>' : '';
    return '<div class="an-row"><span class="an-lab" title="'+esc(i.label)+'">'+esc(i.label)+'</span>'+
           '<span class="an-track"><span class="an-fill'+(opts.alt?' alt':'')+'" style="width:'+pct+'%"></span></span>'+
           '<span class="an-val">'+val+sub+'</span></div>';
  }).join('');
}
function anMonthLabel(m){
  const MN=['ינו','פבר','מרץ','אפר','מאי','יוני','יולי','אוג','ספט','אוק','נוב','דצמ'];
  const p=String(m).split('-'); return (MN[(+p[1])-1]||p[1])+' '+(p[0]||'').slice(2);
}
function renderAnalytics(){
  // ---- Orders analytics (from data already loaded — no backend, no risk) ----
  try {
    const f = anRangeFilter();
    const ords = db.orders.filter(f);
    const revenue = ords.reduce((s,o)=>s+orderTotal(o), 0);
    const cnt = ords.length;
    const aov = cnt ? revenue/cnt : 0;
    const paidCnt = ords.filter(o=>o.paid).length;
    const byCust = {};
    ords.forEach(o=>{ const k=o.customerId||o.phone||o.name; if(k) byCust[k]=(byCust[k]||0)+1; });
    const custCnt = Object.keys(byCust).length;
    const repeat = Object.values(byCust).filter(n=>n>1).length;
    const kp = [
      {l:'הזמנות', v:cnt},
      {l:'הכנסות', v:'₪'+Math.round(revenue).toLocaleString('he-IL'), cls:'good'},
      {l:'הזמנה ממוצעת', v:'₪'+Math.round(aov).toLocaleString('he-IL')},
      {l:'לקוחות חוזרים', v: repeat + (custCnt? ' / '+custCnt : ''), cls: repeat?'urgent':''},
      {l:'שולמו', v: paidCnt + ' / ' + cnt}
    ];
    document.getElementById('anOrderKpis').innerHTML = kp.map(k=>'<div class="kpi '+(k.cls||'')+'"><div class="lab">'+k.l+'</div><div class="val">'+k.v+'</div><div class="sub"></div></div>').join('');

    const revMo = {};
    db.orders.forEach(o=>{ if(o.date){ const m=o.date.slice(0,7); revMo[m]=(revMo[m]||0)+orderTotal(o); }});
    const months = Object.keys(revMo).sort().slice(-8);
    document.getElementById('anRevByMonth').innerHTML = anBars(months.map(m=>({label:anMonthLabel(m), value:revMo[m]})), {money:true});

    const byProd = {};
    ords.forEach(o=>{ (o.items||'').split(/[,\n]/).forEach(line=>{ const m=matchProductLine(line); if(m){ const id=m.product.id; if(!byProd[id]) byProd[id]={name:m.product.name, qty:0, rev:0}; byProd[id].qty+=m.qty; byProd[id].rev+=m.qty*m.product.price; }}); });
    const prodArr = Object.values(byProd);
    const topQty = prodArr.slice().sort((a,b)=>b.qty-a.qty).slice(0,8);
    const topRev = prodArr.slice().sort((a,b)=>b.rev-a.rev).slice(0,8);
    document.getElementById('anTopQty').innerHTML = anBars(topQty.map(p=>({label:p.name, value:p.qty})), {unit:' יח׳'});
    document.getElementById('anTopRev').innerHTML = anBars(topRev.map(p=>({label:p.name, value:p.rev})), {money:true, alt:true});

    const costMap = anCostByPid();
    const withCost = [], without = [];
    Object.entries(byProd).forEach(([id,v])=>{
      const c=costMap[id];
      if(c){ const prod=(db.products||[]).find(p=>p.id===id); const price=prod?(parseFloat(prod.price)||0):0; const unitProfit=price-c.cost; const profit=unitProfit*v.qty; if(isFinite(profit)) withCost.push({name:v.name, profit:profit, margin: price>0?unitProfit/price:0}); }
      else { without.push(v.name); }
    });
    const topProfit = withCost.sort((a,b)=>b.profit-a.profit).slice(0,8);
    let profHtml = topProfit.length ? anBars(topProfit.map(p=>({label:p.name, value:Math.round(p.profit), sub:Math.round(p.margin*100)+'%'})), {money:true, alt:true}) : '<div class="an-empty">אין עדיין מוצר עם מתכון שמור שנמכר בטווח</div>';
    if(without.length){ profHtml += '<div style="font-size:12.5px;color:var(--mute);margin-top:10px;border-top:1px solid #f0e2cf;padding-top:8px">ל-'+without.length+' מוצרים שנמכרו אין מתכון, אז אי-אפשר לחשב להם רווח: '+without.slice(0,6).map(esc).join(', ')+(without.length>6?' ועוד…':'')+'. הוסיפי מתכון ב-🧮 תמחור כדי לראות את הרווח שלהם.</div>'; }
    document.getElementById('anProfit').innerHTML = profHtml;

    const pickup = ords.filter(o=>o.fulfillment!=='delivery').length;
    const delivery = ords.filter(o=>o.fulfillment==='delivery').length;
    document.getElementById('anFulfill').innerHTML = anBars([{label:'איסוף 🏠', value:pickup},{label:'משלוח 🚚', value:delivery}], {});

    const pay = {};
    ords.forEach(o=>{ const k=o.paymentMethod || 'לא צויין'; pay[k]=(pay[k]||0)+1; });
    document.getElementById('anPayment').innerHTML = anBars(Object.entries(pay).sort((a,b)=>b[1]-a[1]).map(([k,v])=>({label:k, value:v})), {alt:true});

    const dow=[0,0,0,0,0,0,0];
    ords.forEach(o=>{ if(o.date){ const p=o.date.split('-'); const d=new Date(+p[0],+p[1]-1,+p[2]); if(!isNaN(d.getTime())) dow[d.getDay()]++; }});
    const DOWN=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
    document.getElementById('anWeekday').innerHTML = anBars(dow.map((v,i)=>({label:DOWN[i], value:v})), {alt:true});
  } catch(e){ console.warn('renderAnalytics orders', e); }
  // ---- Web traffic (from carmel-agent) — isolated; never blocks the above ----
  anLoadWeb();
}
function anWebUnavailable(msg){
  const k=document.getElementById('anWebKpis'); if(k) k.innerHTML='';
  ['anTopViewed','anTopDwell','anReferrers','anFunnel','anInterest','anCities','anRevSource','anHours','anWeekdayWeb','anHeatmap'].forEach(id=>{ const el=document.getElementById(id); if(el) el.innerHTML='<div class="an-empty">—</div>'; });
  const note=document.getElementById('anWebNote'); if(note) note.textContent=msg||'';
}
function anRefLabel(h){
  h=String(h||'').toLowerCase();
  if(!h||h==='direct') return 'ישיר / שמור';
  if(h.indexOf('whatsapp')>-1||h==='wa') return 'וואטסאפ';
  if(h.indexOf('instagram')>-1||h==='ig') return 'אינסטגרם';
  if(h.indexOf('facebook')>-1||h==='fb') return 'פייסבוק';
  if(h.indexOf('google')>-1) return 'גוגל';
  if(h.indexOf('tiktok')>-1) return 'טיקטוק';
  if(h.indexOf('youtube')>-1||h.indexOf('youtu.be')>-1) return 'יוטיוב';
  if(h.indexOf('t.co')>-1||h.indexOf('twitter')>-1||h.indexOf('x.com')>-1) return 'X/טוויטר';
  return h;
}
// Phase 0 — sales units per product id, in the current range (joins with web views/adds).
function anSalesByPid(){
  const f = anRangeFilter(); const out = {};
  (db.orders||[]).filter(f).forEach(o=>{ (o.items||'').split(/[,\n]/).forEach(line=>{ const m=matchProductLine(line); if(m){ const id=m.product.id; if(!out[id]) out[id]={name:m.product.name, qty:0, rev:0}; out[id].qty+=m.qty; out[id].rev+=m.qty*m.product.price; }}); });
  return out;
}
// Browsing funnel: visitors -> add-to-cart -> checkout started -> actual orders.
function anFunnelRender(fn){
  const el = document.getElementById('anFunnel'); if(!el) return;
  fn = fn || {};
  const ords = (db.orders||[]).filter(anRangeFilter()).length;
  const vis = fn.visitors||0, add = fn.addToCarts||0, co = fn.checkouts||0;
  if(!vis && !add && !co && !ords){ el.innerHTML='<div class="an-empty">אין נתונים בטווח</div>'; return; }
  const steps = [
    {l:'מבקרים', v:vis}, {l:'הוסיפו לעגלה', v:add},
    {l:'התחילו הזמנה', v:co}, {l:'הזמנות בפועל', v:ords}
  ];
  const max = Math.max(vis, add, co, ords, 1);
  el.innerHTML = steps.map((s,i)=>{
    const pct = Math.max(2, Math.round((s.v/max)*100));
    const cv = (i>0 && vis) ? ' <span class="an-cv">· '+Math.round((s.v/vis)*100)+'% מהמבקרים</span>' : '';
    return '<div class="an-step"><span class="an-lab">'+s.l+'</span>'+
           '<span class="an-track"><span class="an-fill" style="width:'+pct+'%"></span></span>'+
           '<span class="an-val">'+(s.v).toLocaleString('he-IL')+cv+'</span></div>';
  }).join('');
}
// Interest vs sales: which products draw eyes but don't convert, and which are quiet stars.
function anInterestRender(products){
  const el = document.getElementById('anInterest'); if(!el) return;
  const sales = anSalesByPid();
  const rows = (products||[]).filter(p=>p.views>=1);
  if(!rows.length){ el.innerHTML='<div class="an-empty">אין נתוני צפיות בטווח</div>'; return; }
  const enriched = rows.map(p=>{
    const sold = (sales[p.pid]||{}).qty || 0;
    const addRate = p.addRate || 0;
    const sellRate = p.views ? sold/p.views : 0;
    let chip='ok', txt='✅ מתעניינים';
    if(p.views < 5){ chip='low'; txt='👁️ מעט צפיות'; }
    else if(sellRate>=0.12 && sold>=2){ chip='star'; txt='⭐ ממיר חזק — לדחוף'; }
    else if(addRate<0.06 && sold<1){ chip='leak'; txt='🔻 מושך עין, לא נמכר'; }
    else if(addRate>=0.06){ chip='ok'; txt='✅ מתעניינים'; }
    else { chip='low'; txt='👁️ נצפה, מעט פעולה'; }
    const priority = chip==='leak'?0 : chip==='star'?1 : chip==='ok'?2 : 3;
    return {p, sold, addRate, chip, txt, priority};
  }).sort((a,b)=> a.priority-b.priority || b.p.views-a.p.views).slice(0,12);
  el.innerHTML = enriched.map(e=>{
    const name = e.p.name || e.p.pid;
    const stats = '👁️ '+e.p.views.toLocaleString('he-IL')+' · 🛒 '+Math.round(e.addRate*100)+'% · 🧾 '+e.sold.toLocaleString('he-IL')+' נמכרו';
    return '<div class="an-irow"><span class="an-lab" title="'+esc(name)+'">'+esc(name)+'</span>'+
           '<span class="an-istats">'+stats+'</span>'+
           '<span class="an-chip '+e.chip+'">'+e.txt+'</span></div>';
  }).join('');
}
// Phase 1 + geo — city breakdown and revenue-by-source renderers.
function anCitiesRender(cities){
  const el=document.getElementById('anCities'); if(!el) return;
  const rows=(cities||[]).map(c=>({label:c.city, value:c.count}));
  el.innerHTML = rows.length ? anBars(rows, {alt:true}) : '<div class="an-empty">אין נתוני מיקום בטווח</div>';
}
function anRevSourceRender(rev){
  const el=document.getElementById('anRevSource'); if(!el) return;
  const rows=(rev||[]).filter(r=>(r.revenue||0)>0||(r.checkouts||0)>0).map(r=>({label:anRefLabel(r.source), value:r.revenue||0, sub:(r.checkouts||0)+' הזמנות'}));
  el.innerHTML = rows.length ? anBars(rows, {money:true}) : '<div class="an-empty">עדיין אין הכנסה משויכת למקור — נאסף מהזמנות חדשות</div>';
}
// Phase 3 — when are people online: hour-of-day strip + strong weekdays.
function anHoursRender(hours, hourDays){
  const el=document.getElementById('anHours'); if(!el) return;
  const arr=new Array(24).fill(0);
  (hours||[]).forEach(h=>{ const i=+h.hour; if(i>=0&&i<24) arr[i]=h.count||0; });
  const total=arr.reduce((a,b)=>a+b,0);
  if(!total){ el.innerHTML='<div class="an-empty">אין נתוני שעות בטווח — נאסף מהיום קדימה</div>'; return; }
  const max=Math.max.apply(null,arr); const peak=arr.indexOf(max);
  const pad=n=>(n<10?'0':'')+n;
  const bars=arr.map((v,i)=>'<div class="an-hbar'+(i===peak?' peak':'')+'" title="'+pad(i)+':00 — '+v+'" style="height:'+Math.max(4,Math.round((v/max)*100))+'%"></div>').join('');
  el.innerHTML='<div style="font-size:13px;color:var(--ink2);margin-bottom:2px">שיא גלישה: <strong>'+pad(peak)+':00</strong>'+(((hourDays||0)<7)?' <span style="color:var(--mute);font-weight:400">· נאסף '+(hourDays||0)+' ימים</span>':'')+'</div>'+
    '<div class="an-hours">'+bars+'</div>'+
    '<div class="an-hours-ax"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>';
}
function anWeekdayWebRender(weekdays){
  const el=document.getElementById('anWeekdayWeb'); if(!el) return;
  const DOWN=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
  const arr=new Array(7).fill(0);
  (weekdays||[]).forEach(w=>{ const i=+w.dow; if(i>=0&&i<7) arr[i]=w.count||0; });
  el.innerHTML = arr.some(v=>v>0) ? anBars(arr.map((v,i)=>({label:DOWN[i], value:v})), {}) : '<div class="an-empty">אין נתוני ימים בטווח</div>';
}
// Phase 3+ — weekday × hour heatmap: the exact best window to publish.
function anHeatmapRender(heatmap, peakSlot, hourDays, weekdays){
  const el=document.getElementById('anHeatmap'); if(!el) return;
  const enough=(hourDays||0)>=7; // לא מכריזים על "חלון הכי חזק" עד שבוע שלם של נתוני שעה
  const SH=['א׳','ב׳','ג׳','ד׳','ה׳','ו׳','ש׳'], FULL=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
  const m=heatmap||[]; let max=0;
  m.forEach(row=>(row||[]).forEach(v=>{ if(v>max) max=v; }));
  if(!max){ el.innerHTML='<div class="an-empty">אין נתוני יום×שעה בטווח — נאסף מהיום קדימה</div>'; return; }
  const pad=n=>(n<10?'0':'')+n;
  const color=v=>{ if(!v) return '#f4ede1'; const a=(0.16+0.84*(v/max)).toFixed(2); return 'rgba(202,162,74,'+a+')'; };
  let head='<tr><th></th>';
  for(let h=0;h<24;h++){ head+='<th class="hd">'+(h%3===0?pad(h):'')+'</th>'; }
  head+='</tr>';
  let body='';
  for(let d=0;d<7;d++){
    body+='<tr><td class="rl">'+SH[d]+'</td>';
    for(let h=0;h<24;h++){
      const v=(m[d]&&m[d][h])||0;
      const pk=enough&&peakSlot&&peakSlot.dow===d&&peakSlot.hour===h;
      body+='<td><div class="cell'+(pk?' pk':'')+'" title="'+SH[d]+' '+pad(h)+':00 — '+v+'" style="background:'+color(v)+'"></div></td>';
    }
    body+='</tr>';
  }
  let callout;
  if(enough && peakSlot){
    callout='<div style="font-size:13px;color:var(--ink2);margin-bottom:4px">החלון הכי חזק: <strong>'+FULL[peakSlot.dow]+' '+pad(peakSlot.hour)+':00</strong> — הזמן האידיאלי לפרסם</div>';
  } else {
    let topDay='', mx=-1;
    (weekdays||[]).forEach(w=>{ if((w.count||0)>mx){ mx=w.count||0; topDay=FULL[w.dow]; }});
    callout='<div style="font-size:12.5px;color:var(--ink2);margin-bottom:6px;background:#fff6e3;border:1px solid #f0e2cf;border-radius:8px;padding:7px 10px">⏳ נאסף '+(hourDays||0)+' ימים מתוך שבוע — עדיין מוקדם להכריז על "החלון הכי חזק" (מה שמואר הוא בעיקר היום).'+(topDay?' לפי ההיסטוריה, היום החזק ביותר הוא <strong>'+topDay+'</strong>.':'')+'</div>';
  }
  el.innerHTML=callout+'<div class="an-heat"><table>'+head+body+'</table></div>';
}
// Phase 2 — cost per unit from a saved recipe, matched to a product (id → exact name → prefix).
function anRecipeCostPerUnit(r){
  if(!r) return 0;
  let ingredCost=0;
  (r.ingredients||[]).forEach(ing=>{ try{ ingredCost += rowCostBoughtUsed(normalizeIngr(ing)); }catch(e){} });
  const labor=(parseFloat(r.hours)||0)*(parseFloat(r.rate)||0);
  // התקורה נשמרת כפירוט ("gas:3|pack:5|market:0|other:7"); parseFloat על זה החזיר 0 והרווח יצא מנופח.
  const ob=parseOverbreakdown(r.over);
  const overPct=(ob.gas||0)+(ob.pack||0)+(ob.market||0)+(ob.other||0);
  const totalCost=(ingredCost+labor)*(1+overPct/100);
  const yld=parseFloat(r.yield)||0;
  return yld>0 ? totalCost/yld : 0;
}
function anCostByPid(){
  const out={};
  (db.recipes||[]).forEach(r=>{
    const cpu=anRecipeCostPerUnit(r);
    if(!(cpu>0)) return;
    let prod=(db.products||[]).find(p=>p.id===r.id);
    if(!prod && r.name){ const rn=String(r.name).trim(); prod=(db.products||[]).find(p=>p.name&&String(p.name).trim()===rn); }
    if(!prod && r.name){ const r4=String(r.name).slice(0,4); prod=(db.products||[]).find(p=>p.name&&(p.name.includes(r4)||String(r.name).includes(String(p.name).slice(0,4)))); }
    if(prod && !out[prod.id]) out[prod.id]={cost:cpu, name:prod.name};
  });
  return out;
}
// Phase 4 — marketing advisor: build a real summary from loaded data, ask the agent.
function anGetInsights(){
  const box=document.getElementById('anInsights'); const btn=document.getElementById('anInsightsBtn');
  if(!box) return;
  box.innerHTML='<div class="an-empty">חושב המלצות… ⏳</div>';
  if(btn) btn.disabled=true;
  const restore=()=>{ if(btn) btn.disabled=false; };
  try{
    const f=anRangeFilter(); const ords=(db.orders||[]).filter(f);
    const rev=ords.reduce((s,o)=>s+orderTotal(o),0);
    const byProd={};
    ords.forEach(o=>{ (o.items||'').split(/[,\n]/).forEach(line=>{ const m=matchProductLine(line); if(m){ const id=m.product.id; if(!byProd[id]) byProd[id]={name:m.product.name, qty:0, rev:0}; byProd[id].qty+=m.qty; byProd[id].rev+=m.qty*m.product.price; }}); });
    const costMap=anCostByPid();
    const prodList=Object.entries(byProd).map(([id,v])=>{ const c=costMap[id]; const prod=(db.products||[]).find(p=>p.id===id); const price=prod?(parseFloat(prod.price)||0):0; const profit=c?((price-c.cost)*v.qty):null; return {name:v.name, sold:v.qty, revenue:Math.round(v.rev), profit:(profit!=null&&isFinite(profit))?Math.round(profit):null}; }).sort((a,b)=>b.revenue-a.revenue).slice(0,10);
    const dow=[0,0,0,0,0,0,0]; ords.forEach(o=>{ if(o.date){ const p=o.date.split('-'); const dd=new Date(+p[0],+p[1]-1,+p[2]); if(!isNaN(dd.getTime())) dow[dd.getDay()]++; }});
    const DOWN=['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
    const busiest = ords.length ? DOWN[dow.indexOf(Math.max.apply(null,dow))] : '';
    const w=window.anLastWeb||{};
    const summary={
      range:(document.getElementById('anRange')||{}).value,
      web:{ visitors:w.visitors||0, pageviews:w.pageviews||0, checkouts:w.checkouts||0, funnel:w.funnel||null,
            products:(w.products||w.topViewed||[]).slice(0,10), referrers:w.referrers||[], revBySource:w.revBySource||[], cities:w.cities||[] },
      orders:{ count:ords.length, revenue:Math.round(rev), busiestWeekday:busiest, products:prodList }
    };
    Promise.resolve(typeof ensureToken==='function'?ensureToken():true).then(ok=>{
      if(!ok || !accessToken){ box.innerHTML='<div class="an-empty">צריך להתחבר מחדש לגוגל כדי לקבל המלצות.</div>'; restore(); return; }
      fetch(AGENT_URL.replace(/\/$/,'')+'/api/insights', { method:'POST', headers:{'Content-Type':'application/json','Authorization':'Bearer '+accessToken}, body:JSON.stringify({summary}) })
        .then(r=>r.json()).then(d=>{ anRenderInsights(d); restore(); })
        .catch(e=>{ box.innerHTML='<div class="an-empty">לא הצלחתי לקבל המלצות כרגע. נסי שוב בעוד רגע.</div>'; restore(); });
    }).catch(e=>{ box.innerHTML='<div class="an-empty">תקלה זמנית בהתחברות.</div>'; restore(); });
  }catch(e){ box.innerHTML='<div class="an-empty">תקלה בחישוב הסיכום.</div>'; restore(); }
}
function anRenderInsights(d){
  const box=document.getElementById('anInsights'); if(!box) return;
  if(!d || d.configured===false){ box.innerHTML='<div class="an-empty">'+esc((d&&d.note)||'היועץ עדיין לא חובר.')+'</div>'; return; }
  const recs=(d.recommendations||[]);
  if(!recs.length){ box.innerHTML='<div class="an-empty">אין מספיק נתונים להמלצות עדיין — תני לאתר עוד כמה ימים של תנועה.</div>'; return; }
  const col={high:'#c62828', medium:'#a9772a', low:'#5b6470'}, bg={high:'#ffebee', medium:'#fff6e3', low:'#eef0f2'}, plab={high:'דחוף', medium:'כדאי', low:'רעיון'};
  box.innerHTML = recs.map(r=>{
    const pr=(r.priority==='high'||r.priority==='medium'||r.priority==='low')?r.priority:'medium';
    return '<div style="border:1px solid #f0e2cf;border-radius:12px;padding:12px 14px;margin-bottom:10px;background:#fff">'+
      '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">'+
        '<span style="font-size:11px;font-weight:700;padding:2px 9px;border-radius:9px;color:'+col[pr]+';background:'+bg[pr]+'">'+plab[pr]+'</span>'+
        '<strong style="color:var(--ink)">'+esc(r.title||'')+'</strong>'+
      '</div>'+
      (r.why?'<div style="font-size:13.5px;color:var(--ink2);margin:2px 0">📊 '+esc(r.why)+'</div>':'')+
      (r.action?'<div style="font-size:13.5px;color:var(--ink);margin-top:4px">✅ '+esc(r.action)+'</div>':'')+
    '</div>';
  }).join('');
}
async function anLoadWeb(){
  try {
    const sel=(document.getElementById('anRange')||{}).value||'all';
    const days = sel==='month' ? 31 : (sel==='all' ? 365 : (parseInt(sel,10)||30));
    let ok=false; try{ ok=await ensureToken(); }catch(e){}
    if(!ok || !accessToken){ anWebUnavailable('צריך להתחבר מחדש לגוגל כדי לראות נתוני צפיות.'); return; }
    const resp = await fetch(AGENT_URL.replace(/\/$/,'')+'/api/analytics', {
      method:'POST',
      headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+accessToken },
      body: JSON.stringify({ days })
    });
    if(!resp.ok){ anWebUnavailable('מעקב הצפיות עדיין לא הופעל.'); return; }
    let d={}; try{ d=await resp.json(); }catch(e){}
    if(!d || d.configured===false){ anWebUnavailable((d&&d.note) ? d.note : 'מעקב הצפיות עדיין לא הופעל (צריך לחבר את מאגר הנתונים).'); return; }
    const online=d.onlineNow||0;
    const wk=[
      {l:'אונליין עכשיו', v:online, live:true},
      {l:'מבקרים (טווח)', v:(d.visitors||0).toLocaleString('he-IL')},
      {l:'צפיות בדפים', v:(d.pageviews||0).toLocaleString('he-IL')},
      {l:'התחילו הזמנה', v:(d.checkouts||0).toLocaleString('he-IL')},
      {l:'נייד / מחשב', v:(d.mobile||0)+' / '+(d.desktop||0)}
    ];
    document.getElementById('anWebKpis').innerHTML = wk.map(k=>'<div class="kpi"><div class="lab">'+k.l+'</div><div class="val">'+(k.live?'<span class="an-live"><span class="an-dot '+(online>0?'on':'')+'"></span>'+k.v+'</span>':k.v)+'</div><div class="sub"></div></div>').join('');
    document.getElementById('anTopViewed').innerHTML = anBars((d.topViewed||[]).map(p=>({label:p.name||p.pid, value:p.views})), {unit:' צפ׳'});
    document.getElementById('anTopDwell').innerHTML  = anBars((d.topDwell||[]).map(p=>({label:p.name||p.pid, value:Math.round((p.avgMs||0)/1000)})), {unit:' שנ׳', alt:true});
    var refAgg={}; (d.referrers||[]).forEach(function(r){ var l=anRefLabel(r.host); refAgg[l]=(refAgg[l]||0)+(r.count||0); });
    var refRows=Object.keys(refAgg).map(function(l){return {label:l,value:refAgg[l]};}).sort(function(a,b){return b.value-a.value;});
    document.getElementById('anReferrers').innerHTML = anBars(refRows, {alt:true});
    anFunnelRender(d.funnel);
    anInterestRender(d.products);
    window.anLastWeb = d;
    anCitiesRender(d.cities);
    anRevSourceRender(d.revBySource);
    anHoursRender(d.hours, d.hourDays);
    anWeekdayWebRender(d.weekdays);
    anHeatmapRender(d.heatmap, d.peakSlot, d.hourDays, d.weekdays);
    const note=document.getElementById('anWebNote');
    if(note) note.textContent='נאסף אנונימית, בלי עוגיות ובלי שמירת זהות.';
  } catch(e){ anWebUnavailable('לא הצלחתי לטעון נתוני צפיות כרגע.'); }
}

/* ============ SHOPPING LIST ============ */
function generateShoppingList(){
  const open = db.orders.filter(o=>o.status==='new'||o.status==='confirmed'||o.status==='baking');
  if(!open.length){
    document.getElementById('shopList').innerHTML='<div style="color:var(--mute);text-align:center;padding:20px">אין הזמנות פתוחות</div>';
    return;
  }
  if (!db.recipes || db.recipes.length===0){
    document.getElementById('shopList').innerHTML='<div style="background:#fff3e0;padding:14px;border-radius:8px;color:var(--ink2);text-align:center">⚠️ אין מתכונים שמורים עדיין.<br>היכנסי ל-🧮 תמחור, מלאי מתכון, ולחצי "💾 שמירת מתכון".<br>אחר כך הרשימה כאן תחושב אוטומטית מהמתכונים האמיתיים שלך.</div>';
    return;
  }
  // For each open order, match items to recipes
  const batchesPerRecipe = {}; // recipeId -> batches
  const unmatched = []; // {orderName, line}
  open.forEach(o=>{
    const lines = (o.items||'').split(/[,\n]/).map(x=>x.trim()).filter(Boolean);
    lines.forEach(line=>{
      const m = line.match(/(\d+(?:\.\d+)?)/);
      if (!m) { unmatched.push({order:o.name, line}); return; }
      const qty = parseFloat(m[1]);
      // Match recipe by name substring
      const lt = line;
      // Match by best word overlap. All recipes share "עוגיות", so comparing a
      // 5-char prefix can't tell them apart — compare the full name's words and
      // pick the recipe whose words best match this order line.
      let recipe = null, _bestHits = 0;
      db.recipes.forEach(r => {
        if (!r.name) return;
        const words = r.name.split(/\s+/).map(w => w.trim()).filter(w => w.length >= 2);
        if (!words.length) return;
        const hits = words.filter(w => lt.includes(w)).length;
        if (hits > _bestHits) { _bestHits = hits; recipe = r; }
      });
      if (!recipe || _bestHits === 0){ unmatched.push({order:o.name, line}); return; }
      // Convert the ordered quantity into actual units. A product sold by the
      // package (unit text like "מארז של כ-30 יח׳") means each ordered qty is a
      // package of N units — so multiply. "ליחידה" means qty already = units.
      const prod = (db.products||[]).find(p => p.name && lt.includes(p.name));
      let unitsOrdered = qty;
      if (prod){
        const u = String(prod.unit||'');
        const um = u.match(/(\d+)/);
        if (um && /מארז|מארזי/.test(u)) unitsOrdered = qty * parseInt(um[1], 10);
      }
      const y = parseFloat(recipe.yield) || 30;
      const batches = unitsOrdered / y;
      batchesPerRecipe[recipe.id] = (batchesPerRecipe[recipe.id]||0) + batches;
    });
  });
  // Aggregate ingredients
  const need = {}; // "name|unit" -> qty
  const recipeBatches = []; // for display
  Object.entries(batchesPerRecipe).forEach(([rid, batches])=>{
    const r = db.recipes.find(x=>x.id===rid);
    if (!r) return;
    recipeBatches.push({name:r.name, batches:batches, yield:r.yield});
    (r.ingredients||[]).forEach(ing=>{
      const q = parseFloat(ing.q) || 0;
      if (q===0) return;
      const key = ing.n + '|' + (ing.u||'');
      need[key] = (need[key]||0) + (q * batches);
    });
  });

  let html = '<div class="shop-grp"><h3>📦 לאפות</h3>';
  html += '<div style="font-size:13px;color:var(--ink2);padding:2px 0 10px;line-height:1.65">כמה לאפות מכל סוג, מחושב אוטומטית מההזמנות הפתוחות.<br>המספר המודגש = כמות היחידות לאפייה. בסוגריים = איזה חלק ממתכון מלא להכין.</div><ul>';
  if (recipeBatches.length === 0){
    html += '<li style="color:var(--mute)">לא נמצאו התאמות בין ההזמנות למתכונים השמורים</li>';
  } else {
    recipeBatches.forEach(rb=>{
      const units = Math.round(rb.batches*(parseFloat(rb.yield)||30));
      html += `<li><span><strong>${esc(rb.name)}</strong></span><span><strong>${units} יח׳</strong> <span style="color:var(--mute);font-size:13px">(${rb.batches.toFixed(2)} ממתכון)</span></span></li>`;
    });
  }
  html += '</ul></div>';

  html += '<div class="shop-grp"><h3>🛒 מצרכים לקנות</h3><ul>';
  if (Object.keys(need).length === 0){
    html += '<li style="color:var(--mute)">לא נמצאו מצרכים — ודאי שיש מתכונים שמורים</li>';
  } else {
    Object.entries(need).sort().forEach(([key,amt])=>{
      const [n,u] = key.split('|');
      html += `<li><span>${esc(n)}</span><span><strong>${amt.toFixed(2)} ${esc(u)}</strong></span></li>`;
    });
  }
  html += '</ul></div>';

  if (unmatched.length){
    html += '<div class="shop-grp"><h3>⚠️ לא זוהו (חסר מתכון)</h3><ul>';
    unmatched.forEach(u=>{ html += `<li><span>${esc(u.order)}</span><span style="color:var(--mute);font-size:12px">${esc(u.line)}</span></li>`; });
    html += '</ul><div style="font-size:13px;color:var(--ink2);padding:8px">הוסיפי מתכון תואם ב-🧮 תמחור כדי שאלה יחושבו אוטומטית.</div></div>';
  }
  document.getElementById('shopList').innerHTML = html;
}

function copyShoppingList(){
  const txt=document.getElementById('shopList').innerText;
  navigator.clipboard.writeText(txt).then(()=>toast('הועתק ✓','ok'));
}


/* ============ RECIPES (saved in Google Sheets) ============ */
async function saveRecipe(){
  const name = document.getElementById('prName').value.trim();
  if (!name) { toast('יש למלא שם מוצר','err'); return; }
  const rows=document.querySelectorAll('#ingrList .pricing-row');
  const ingredients=[];
  rows.forEach(r=>{
    const ing = readIngrRow(r);
    if (ing.n) ingredients.push(ing);
  });
  const existing = db.recipes.find(r => r.name === name);
  const recipe = {
    id: existing ? existing.id : uid('r'),
    name,
    yield: document.getElementById('prYield').value,
    hours: document.getElementById('prHours').value,
    rate: document.getElementById('prRate').value,
    over: serializeOverbreakdown(),
    mult: document.getElementById('prMult').value,
    ingredients
  };
  // המתכונים לא נטענו בסנכרון האחרון — "לא קיים" אולי לא נכון, ושמירה הייתה יוצרת מתכון כפול.
  if (!existing && _loadFailed.Recipes) { alert('המתכונים לא נטענו מהגיליון בסנכרון האחרון.\nלחצי "סנכרון" ואז שמרי שוב.'); return; }
  const idx = existing ? db.recipes.findIndex(r => r.id === existing.id) : -1;
  if (existing) db.recipes[idx] = recipe; else db.recipes.push(recipe);
  saveCache(); refreshRecipesList();
  const ok = await ensureToken();
  if (!ok || !accessToken) { needRelogin('המתכון'); return; }
  setSync('syncing','שומר...');
  try {
    await ensureGapi();
    if (existing) { if (!(await updateRowById('Recipes', recipe.id, idx, recipeToRow(recipe)))) { await rowGone('המתכון'); return; } }
    else await appendRow('Recipes', recipeToRow(recipe));
    setSync('ok','מסונכרן'); toast('המתכון "'+name+'" '+(existing?'עודכן':'נשמר')+' ✓','ok');
  } catch(e){ console.error('saveRecipe failed:',e); setSync('err','שגיאת שמירה'); alert('המתכון לא נשמר בגיליון (' + gErr(e) + '). נסי שוב.'); }
}

function loadRecipe(name){
  if (!name) return;
  const r = db.recipes.find(x => x.name === name);
  if (!r) { toast('לא נמצא','err'); return; }
  document.getElementById('prName').value = r.name;
  document.getElementById('prYield').value = r.yield;
  document.getElementById('prHours').value = r.hours;
  document.getElementById('prRate').value = r.rate;
  applyOverbreakdown(parseOverbreakdown(r.over));
  document.getElementById('prMult').value = r.mult;
  document.getElementById('ingrList').innerHTML='';
  // normalizeIngr inside addIngrRow handles both old {n,q,u,p} and new shapes.
  (r.ingredients||[]).forEach(ing => addIngrRow(ing));
  if (!r.ingredients || r.ingredients.length===0) for (let i=0;i<3;i++) addIngrRow();
  calcPricing();
  toast('נטען: '+name,'ok');
}

async function deleteRecipe(){
  const name = document.getElementById('prName').value.trim();
  if (!name) { toast('בחר/י קודם מתכון לטעון','err'); return; }
  if (!confirm('למחוק את המתכון "'+name+'"?')) return;
  const idx = db.recipes.findIndex(r => r.name === name);
  if (idx < 0) { toast('לא נמצא','err'); return; }
  const rid = db.recipes[idx].id;
  const ok = await ensureToken();
  if (!ok || !accessToken) { needRelogin('המחיקה'); return; }
  try {
    await ensureGapi();
    await deleteRowById('Recipes', rid, idx);   // איתור לפי מזהה; מהמסך יורד רק אחרי שנמחק מהגיליון
    const li = db.recipes.findIndex(r => r.id === rid);
    if (li >= 0) db.recipes.splice(li,1);
    saveCache(); refreshRecipesList(); clearPricing();
    toast('המתכון נמחק','ok');
  } catch(e){ console.error(e); alert('המחיקה נכשלה (' + gErr(e) + '). נסי שוב.'); }
}

function refreshRecipesList(){
  const sel = document.getElementById('recipeLoad');
  if (!sel) return;
  const names = (db.recipes||[]).map(r=>r.name).sort();
  sel.innerHTML = '<option value="">-- טען מתכון שמור --</option>' + names.map(n=>`<option value="${n.replace(/"/g,'&quot;')}">${n}</option>`).join('');
}

/* ============ HELPERS ============ */
function closeModal(id){document.getElementById(id).classList.remove('show');}
function toast(msg,kind){const t=document.getElementById('toast');t.textContent=msg;t.className='toast show '+(kind||'');setTimeout(()=>t.classList.remove('show'),2500);}
function esc(s){return String(s||'').replace(/[<>&"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));}
function uid(p){return p+'-'+Date.now()+'-'+Math.random().toString(36).slice(2,8);}

/* ============ AI ASSISTANT (chat) ============ */
let _asstHistory = [];   // [{role:'user'|'assistant'|'sys', content}]
let _asstInited = false;
let _asstBusy = false;

function initAssistant(){
  if (_asstInited) return;
  _asstInited = true;
  asstRender();
  asstAddBot('היי קרן 🍪 איך אפשר לעזור? אפשר לשאול אותי על האתר, על המלאי או על ההגדרות, לדבר 🎙️ או לצרף צילום מסך 🖼️ — או לבקש לשנות משהו.');
  // הדבקת תמונה (Ctrl+V) ישירות לצ'אט
  const inp=document.getElementById('asstInput');
  if(inp && !inp._pasteWired){ inp._pasteWired=true; inp.addEventListener('paste',(e)=>{
    const items=(e.clipboardData&&e.clipboardData.items)||[];
    for(const it of items){ if(it.type && it.type.indexOf('image')===0){ const f=it.getAsFile(); if(f){ e.preventDefault(); asstSetImage(f); break; } } }
  }); }
}

// מרנדר מרקדאון בסיסי בבטחה (מודגש, קישורים, שורות) — קודם בריחה, ואז המרה.
function asstMd(s){
  let h = esc(s);
  h = h.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:var(--p);text-decoration:underline">$1</a>');
  h = h.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  h = h.replace(/\n/g, '<br>');
  return h;
}
function asstContentHtml(m){
  if (Array.isArray(m.content)){
    return m.content.map(b=>{
      if(b && b.type==='image' && b.source) return '<img class="chatimg" src="data:'+b.source.media_type+';base64,'+b.source.data+'">';
      if(b && b.type==='text') return m.role==='assistant' ? asstMd(b.text) : esc(b.text).replace(/\n/g,'<br>');
      return '';
    }).join('');
  }
  return m.role==='assistant' ? asstMd(m.content) : esc(m.content).replace(/\n/g,'<br>');
}
function asstRender(){
  const box = document.getElementById('asstMsgs');
  if (!box) return;
  box.innerHTML = _asstHistory.map(m=>{
    const cls = m.role==='user' ? 'me' : (m.role==='sys' ? 'sys' : 'bot');
    return '<div class="asst-b '+cls+'">'+asstContentHtml(m)+'</div>';
  }).join('');
  box.scrollTop = box.scrollHeight;
}
function asstAddBot(text){ _asstHistory.push({role:'assistant', content:text}); asstRender(); }
function asstAddSys(text){ _asstHistory.push({role:'sys', content:text}); asstRender(); }

function asstQuick(q){
  const inp = document.getElementById('asstInput');
  if (inp) inp.value = q;
  sendAssistantMessage();
}

// צילום-מצב קומפקטי של הנתונים שהמוח צריך כדי לענות ולפעול.
function buildAssistantSnapshot(){
  const products = (db.products||[]).filter(p=>p.id!=='__settings__').map(p=>({
    id:p.id, name:p.name, price:p.price, qty:p.qty, published:!!p.published,
    kosher:p.kosher, unit:p.unit, sortOrder:p.sortOrder, minOrder:p.minOrder,
    flavors:p.flavors||''
  }));
  const s = Object.assign({}, DEFAULT_SETTINGS, db.settings||{});
  let hours, overrides;
  try { hours = JSON.parse(s.hours); } catch(e){ hours = null; }
  try { overrides = JSON.parse(s.overrides); } catch(e){ overrides = []; }
  return {
    settings: {
      acceptingOrders: isAcceptingValue(s.acceptingOrders),
      leadDays: parseInt(s.leadDays,10)||0,
      closedMessage: s.closedMessage||'',
      hours: hours, overrides: overrides
    },
    products: products,
    dayNames: ['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'],
    today: todayStr()
  };
}

async function sendAssistantMessage(){
  if (_asstBusy) return;
  const inp = document.getElementById('asstInput');
  if (!inp) return;
  const text = (inp.value||'').trim();
  const img = _asstPendingImg;
  if (!text && !img) return;
  inp.value = '';
  let content;
  if (img){
    content = [{ type:'image', source:{ type:'base64', media_type:img.mediaType, data:img.data } },
               { type:'text', text: text || 'מה את/ה רואה בצילום הזה? עזרי לי לפי מה שרואים.' }];
  } else { content = text; }
  asstClearImage();
  _asstHistory.push({role:'user', content});
  asstRender();
  asstSetBusy(true);
  asstShowTyping(true);
  try {
    const ok = await ensureToken();
    if (!ok || !accessToken){ asstShowTyping(false); setSyncRelogin(); asstAddSys('צריך להתחבר מחדש לגוגל כדי שאוכל לעבוד. לחצי על התג האדום למעלה ("ההתחברות פגה") ואז שלחי שוב.'); asstSetBusy(false); return; }
    const apiMsgs = _asstHistory.filter(m=>m.role==='user'||m.role==='assistant').map(m=>({role:m.role, content:m.content}));
    const resp = await fetch(AGENT_URL.replace(/\/$/,'') + '/api/chat', {
      method:'POST',
      headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+accessToken },
      body: JSON.stringify({ messages: apiMsgs, snapshot: buildAssistantSnapshot() })
    });
    asstShowTyping(false);
    if (!resp.ok){
      let msg = 'שגיאה ('+resp.status+').';
      if (resp.status===401||resp.status===403) msg = 'אין לי הרשאה כרגע. לחצי על התג האדום למעלה כדי להתחבר מחדש, ואז שלחי שוב.';
      else if (resp.status>=500) msg = 'המוח לא זמין כרגע, נסי שוב עוד רגע.';
      asstAddSys(msg); asstSetBusy(false); return;
    }
    const data = await resp.json();
    if (data.reply) asstAddBot(data.reply);
    if (data.pendingActions && data.pendingActions.actions && data.pendingActions.actions.length){
      asstShowConfirm(data.pendingActions);
    }
    if (data.pendingCode && data.pendingCode.edits && data.pendingCode.edits.length){
      asstShowCodeConfirm(data.pendingCode, data.codeEnabled);
    }
  } catch(e){
    asstShowTyping(false);
    asstAddSys('לא הצלחתי להתחבר למוח. בדקי חיבור אינטרנט ונסי שוב.');
    console.error('[assistant]', e);
  } finally {
    asstSetBusy(false);
  }
}

function asstSetBusy(b){ _asstBusy=b; const btn=document.getElementById('asstSend'); if(btn) btn.disabled=b; }
let _asstTypingTimer=null;
function asstShowTyping(on){
  const box=document.getElementById('asstMsgs'); if(!box) return;
  let t=document.getElementById('asstTyping');
  if(on){
    if(!t){ t=document.createElement('div'); t.id='asstTyping'; t.className='asst-typing'; t.textContent='כותב/ת...'; box.appendChild(t);}
    box.scrollTop=box.scrollHeight;
    clearTimeout(_asstTypingTimer);
    // אם זה לוקח זמן — כנראה מחפש/ת באינטרנט; להראות שזה עובד.
    _asstTypingTimer=setTimeout(()=>{ const e=document.getElementById('asstTyping'); if(e) e.textContent='מחפש/ת מידע… (כמה שניות)'; }, 5000);
  } else {
    clearTimeout(_asstTypingTimer);
    if(t){ t.remove(); }
  }
}

// ---- הקלטה קולית (זיהוי דיבור מובנה של הדפדפן, עברית) ----
let _asstRec=null, _asstRecording=false, _asstRecBase='';
function asstMicSupported(){ return ('webkitSpeechRecognition' in window) || ('SpeechRecognition' in window); }
function asstMicUI(on){ const b=document.getElementById('asstMic'); if(b){ b.classList.toggle('rec',on); b.textContent= on?'⏹️':'🎙️'; } }
function asstStopMic(){ if(_asstRec){ try{ _asstRec.stop(); }catch(e){} } _asstRecording=false; asstMicUI(false); }
function toggleAsstMic(){
  if(!asstMicSupported()){
    initAssistant();
    asstAddSys('הקלטה קולית לא נתמכת בדפדפן הזה. נסי בכרום במחשב או באנדרואיד (אם את על אייפון — תגידו לטל ונוסיף תמיכה).');
    return;
  }
  if(_asstRecording){ asstStopMic(); return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const r = new SR();
  r.lang='he-IL'; r.continuous=true; r.interimResults=true;
  const inp=document.getElementById('asstInput');
  _asstRecBase = inp && inp.value ? inp.value.replace(/\s+$/,'')+' ' : '';
  let finalText='';
  r.onresult=(e)=>{
    let interim='';
    for(let i=e.resultIndex;i<e.results.length;i++){
      const t=e.results[i][0].transcript;
      if(e.results[i].isFinal) finalText+=t+' '; else interim+=t;
    }
    if(inp) inp.value = _asstRecBase + finalText + interim;
  };
  r.onerror=(e)=>{ const err=e&&e.error; asstStopMic(); if(err && err!=='no-speech' && err!=='aborted'){ initAssistant(); asstAddSys('בעיה בהקלטה: '+(err==='not-allowed'?'אין הרשאת מיקרופון — אשרי גישה למיקרופון בדפדפן':err)); } };
  r.onend=()=>{ _asstRecording=false; _asstRec=null; asstMicUI(false); };
  _asstRec=r; _asstRecording=true; asstMicUI(true);
  try{ r.start(); }catch(e){ _asstRecording=false; _asstRec=null; asstMicUI(false); }
}

// ---- צירוף צילום מסך / תמונה (Claude קורא אותה) ----
let _asstPendingImg=null; // {data(base64), mediaType, dataUrl}
function asstResizeImage(file){
  return new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(file);
    const img=new Image();
    img.onload=()=>{
      URL.revokeObjectURL(url);
      let w=img.naturalWidth||img.width, h=img.naturalHeight||img.height;
      const max=1400; if(w>max||h>max){ const s=Math.min(max/w,max/h); w=Math.max(1,Math.round(w*s)); h=Math.max(1,Math.round(h*s)); }
      const c=document.createElement('canvas'); c.width=w; c.height=h;
      c.getContext('2d').drawImage(img,0,0,w,h);
      const dataUrl=c.toDataURL('image/jpeg',0.85);
      resolve({ data:dataUrl.split(',')[1], mediaType:'image/jpeg', dataUrl });
    };
    img.onerror=()=>{ URL.revokeObjectURL(url); reject(new Error('bad image')); };
    img.src=url;
  });
}
async function asstSetImage(file){
  try{
    if(!file || !/^image\//.test(file.type||'')) return;
    const r=await asstResizeImage(file);
    _asstPendingImg=r;
    const prev=document.getElementById('asstImgPreview');
    if(prev){ prev.style.display='flex'; prev.innerHTML='<img src="'+r.dataUrl+'"><span style="flex:1;font-size:13px;color:var(--ink2)">צילום מצורף — יישלח עם ההודעה</span><button type="button" onclick="asstClearImage()">הסר</button>'; }
    const inp=document.getElementById('asstInput'); if(inp) inp.focus();
  }catch(e){ initAssistant(); asstAddSys('לא הצלחתי לקרוא את התמונה. נסי קובץ אחר.'); }
}
function asstClearImage(){
  _asstPendingImg=null;
  const prev=document.getElementById('asstImgPreview');
  if(prev){ prev.style.display='none'; prev.innerHTML=''; }
}

// כרטיס אישור: אישור → מבצע; ביטול → מודיע שבוטל.
function asstShowConfirm(pending){
  const box=document.getElementById('asstMsgs'); if(!box) return;
  const div=document.createElement('div');
  div.className='asst-confirm';
  div.innerHTML = '<div class="q">'+esc(pending.summary||'לבצע את השינוי?')+'</div>'+
    '<div class="acts">'+
      '<button class="btn btn-ok" type="button">✓ אשרי וביצוע</button>'+
      '<button class="btn btn-s" type="button">ביטול</button>'+
    '</div>';
  const btns = div.querySelectorAll('button');
  btns[0].onclick = async ()=>{ div.remove(); await applyAssistantActions(pending); };
  btns[1].onclick = ()=>{ div.remove(); asstAddSys('בוטל — לא שונה כלום.'); };
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

// מבצע את הפעולות המאושרות דרך הפונקציות הקיימות (עם ההרשאה של קרן).
async function applyAssistantActions(pending){
  const actions = pending.actions||[];
  const done = [];
  try {
    for (const a of actions){
      if (a.type==='order_settings'){ await applyAsstSettings(a); done.push('הגדרות הזמנות'); }
      else if (a.type==='product_update'){ const nm = await applyAsstProduct(a); done.push('מוצר: '+nm); }
    }
    asstAddSys('✓ בוצע: '+done.join(' · '));
  } catch(e){
    console.error('[assistant apply]', e);
    asstAddSys('⚠️ '+(e.message||'משהו השתבש בביצוע')+(done.length?(' (כן בוצע: '+done.join(', ')+')'):''));
  }
}

// הגדרות הזמנות — ממלא את הטופס ומריץ את saveOrderSettings הקיים (מיזוג עם המצב הנוכחי).
async function applyAsstSettings(a){
  renderSettings();
  if (a.acceptingOrders!=null){ const el=document.getElementById('setAccepting'); if(el) el.checked=!!a.acceptingOrders; }
  if (a.leadDays!=null){ const el=document.getElementById('setLeadDays'); if(el) el.value=String(Math.max(0,parseInt(a.leadDays,10)||0)); }
  if (a.closedMessage!=null){ const el=document.getElementById('setClosedMsg'); if(el) el.value=String(a.closedMessage); }
  if (Array.isArray(a.days)){
    a.days.forEach(d=>{
      const row=document.querySelector('#hoursRows .hours-row[data-day="'+(d.day)+'"]');
      if(!row) return;
      if(d.open!=null) row.querySelector('.h-open').checked=!!d.open;
      if(d.from) row.querySelector('.h-from').value=d.from;
      if(d.to) row.querySelector('.h-to').value=d.to;
    });
  }
  if (Array.isArray(a.specialDates)){
    a.specialDates.forEach(o=>{
      if(!o.date) return;
      _overrides=(_overrides||[]).filter(x=>x.date!==o.date);
      _overrides.push({date:o.date, open:!!o.open});
    });
    renderOverridesList();
  }
  if (!(await saveOrderSettings())) throw new Error('ההגדרות לא נשמרו בגיליון');
}

// מוצר — מאתר לפי id/שם ומעדכן ישירות דרך persistProductRow הקיים.
async function applyAsstProduct(a){
  const list=(db.products||[]).filter(p=>p.id!=='__settings__');
  let p = a.productId ? list.find(x=>x.id===a.productId) : null;
  if (!p && a.productName){
    const nm=String(a.productName).trim();
    p = list.find(x=>x.name===nm) || list.find(x=>String(x.name).includes(nm)) || list.find(x=>nm.includes(String(x.name)));
  }
  if (!p) throw new Error('לא מצאתי את המוצר "'+(a.productName||a.productId||'')+'"');
  const set=a.set||{};
  if (set.price!=null){ const v=parseFloat(set.price); if(v>0) p.price=v; }
  if (set.salePrice!=null){
    const v=parseFloat(set.salePrice);
    if(!(v>0)) p.salePrice=0;                       // 0/ריק = ביטול מבצע
    else if(v>=p.price) asstAddSys('מחיר המבצע ('+v+') לא נמוך מהמחיר הרגיל ('+p.price+') — לא הפעלתי מבצע. בקשי מבצע נמוך מהמחיר.');
    else p.salePrice=v;
  }
  if (set.unit!=null) p.unit=String(set.unit);
  if (set.desc!=null) p.desc=String(set.desc);
  if (set.kosher!=null) p.kosher=String(set.kosher);
  if (set.sortOrder!=null) p.sortOrder=parseInt(set.sortOrder,10)||p.sortOrder;
  if (set.minOrder!=null){ p.minOrder=Math.max(0,parseInt(set.minOrder,10)||0); p.minNote=p.minOrder>0?('* מינימום להזמנה '+p.minOrder+' יח׳'):''; }
  if (set.published!=null) p.published = set.published?1:0;
  if (set.qty!=null){
    const flavors=parseFlavors(p.flavors,p.qty);
    if(!flavors.length) p.qty=Math.max(0,parseInt(set.qty,10)||0);
    else asstAddSys('שמתי לב ש"'+p.name+'" מחולק לטעמים — את הכמות הכוללת לא שיניתי. עדכני טעם ספציפי דרך מסך המוצרים.');
  }
  p.updatedAt=new Date().toISOString();
  saveCache(); renderProducts();
  // העוזר לא מדווח "בוצע" על שינוי שלא נשמר בגיליון.
  if (!(await persistProductRow(p))) throw new Error('השינוי במוצר "' + p.name + '" לא נשמר בגיליון');
  return p.name;
}

// ---- שלב 2: שינוי קוד קל + החזרה אחורה ----
async function asstPost(path, body){
  const ok = await ensureToken();
  if (!ok || !accessToken) throw new Error('צריך להתחבר מחדש לגוגל');
  const resp = await fetch(AGENT_URL.replace(/\/$/,'') + path, {
    method:'POST',
    headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+accessToken },
    body: JSON.stringify(body||{})
  });
  let data={}; try{ data=await resp.json(); }catch(e){}
  return { status: resp.status, data };
}

function asstShowCodeConfirm(pending, codeEnabled){
  const box=document.getElementById('asstMsgs'); if(!box) return;
  const div=document.createElement('div');
  div.className='asst-confirm';
  if (codeEnabled === false){
    div.innerHTML = '<div class="q">✏️ '+esc(pending.summary||'שינוי בקוד')+'</div>'+
      '<div style="font-size:13px;color:var(--mute)">עריכת קוד עוד לא חוברה (ממתין שטל יוסיף טוקן GitHub). בינתיים אפשר לשנות הגדרות ומוצרים.</div>';
    box.appendChild(div); box.scrollTop=box.scrollHeight; return;
  }
  div.innerHTML = '<div class="q">✏️ שינוי בקוד האתר: '+esc(pending.summary||'')+'</div>'+
    '<div style="font-size:12px;color:var(--mute);margin-bottom:8px">'+esc((pending.edits||[]).map(e=>e.path).join(', '))+'</div>'+
    '<div class="acts">'+
      '<button class="btn btn-ok" type="button">✓ אשרי ושנה</button>'+
      '<button class="btn btn-s" type="button">ביטול</button>'+
    '</div>';
  const btns=div.querySelectorAll('button');
  btns[0].onclick=async ()=>{ div.remove(); await asstApplyCode(pending); };
  btns[1].onclick=()=>{ div.remove(); asstAddSys('בוטל — הקוד לא שונה.'); };
  box.appendChild(div); box.scrollTop=box.scrollHeight;
}

async function asstApplyCode(pending){
  asstAddSys('משנה את הקוד...');
  try {
    const { status, data } = await asstPost('/api/apply-code', { summary: pending.summary, edits: pending.edits });
    if (data && data.ok){
      asstAddSys('✓ '+(data.message||'השינוי נדחף.')+' ('+((data.changedFiles||[]).join(', '))+')');
      asstVerifyDeploy();
    } else {
      asstAddSys('⚠️ '+((data && (data.message||data.error)) || ('שגיאה '+status))+'. לא שונה כלום.');
    }
  } catch(e){ asstAddSys('⚠️ '+(e.message||'שגיאת רשת')); }
}

// בדיקה שהאתר עדיין נטען אחרי השינוי (GitHub Pages לוקח ~דקה). אם נראה שבור — החזרה אוטומטית.
async function asstVerifyDeploy(){
  asstAddSys('בודק שהאתר נטען כשורה (כדקה)...');
  let okSite=false;
  for (const waitMs of [70000, 28000]){
    await new Promise(r=>setTimeout(r, waitMs));
    try {
      const r = await fetch('/index.html?cb='+Date.now(), { cache:'no-store' });
      const t = await r.text();
      if (r.ok && /<\/html>/i.test(t) && /Carmel/i.test(t)) { okSite=true; break; }
    } catch(e){ /* ננסה שוב */ }
  }
  if (okSite){ asstAddSys('✓ האתר נטען כרגיל. אם משהו לא נראה לך — אפשר תמיד "↩️ החזר".'); }
  else { asstAddSys('⚠️ האתר לא נראה תקין אחרי השינוי — מחזיר אוטומטית למצב הקודם...'); await asstRollback(true); }
}

async function asstRollback(auto){
  if (!auto) asstAddSys('מחזיר את האתר למצב לפני שינוי-הקוד האחרון...');
  try {
    const { status, data } = await asstPost('/api/rollback', {});
    if (data && data.ok) asstAddSys('↩️ '+(data.message||'הוחזר למצב הקודם.'));
    else asstAddSys('ℹ️ '+((data && (data.message||data.error)) || ('לא הוחזר ('+status+')')));
  } catch(e){ asstAddSys('⚠️ '+(e.message||'שגיאת רשת בהחזרה')); }
}
// תאריכים לפי שעון ישראל. קודם "היום" והחודש חושבו לפי שעון לונדון: בין חצות ל-02:00/03:00 הכול זז יום
// אחורה, ורווח-והפסד הציג חודש קודם תחת תווית החודש הנוכחי (26.11.2026).
function pad2(n){return String(n).padStart(2,'0');}
function ymdLocal(d){return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate());}
function ymLocal(d){return d.getFullYear()+'-'+pad2(d.getMonth()+1);}
function todayStr(){
  try {
    const o={}; new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).forEach(p=>{o[p.type]=p.value;});
    if (o.year && o.month && o.day) return o.year+'-'+o.month+'-'+o.day;
  } catch(e){}
  return ymdLocal(new Date());
}
function addDays(d,n){const x=new Date(d);x.setDate(x.getDate()+n);return x;}
// חשבון ימים על התאריך עצמו (UTC טהור) — בלי תלות בשעון קיץ/חורף של המכשיר.
function addDaysStr(s,n){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s||''));const d=m?new Date(Date.UTC(+m[1],+m[2]-1,+m[3])):new Date(s);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function isoDate(d){return ymdLocal(d);}
function sleep(ms){return new Promise(r=>setTimeout(r,ms));}
function stLabel(id){const s=STATUSES.find(x=>x.id===id);return s?s.label:id;}

/* ============ קבלה ללקוח: סטטוס שליחה + "שלח שוב" (API של הבוט בשרת) ============ */
// הבוט (carmel-twilio) שולח את הקבלה בוואטסאפ ומאמת מסירה. כאן רק שואלים אותו מה קרה, ומבקשים לשלוח שוב.
// אימות: אותו טוקן גוגל של הדשבורד (Bearer) — רק המיילים המורשים.
const RECEIPT_API = 'https://chelek.online/carmel-receipt';
const _rcpt = {}; // orderId -> {state,status,at,by,err}
let _rcptQueueTimer = null;
function rcptNumber(url){ const m = /_(\d+)$/.exec(String(url||'')); return m ? String(parseInt(m[1],10)) : ''; }
function rcptWhen(at){ if(!at) return ''; try { return ' · ' + new Date(at).toLocaleString('he-IL',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}); } catch(e){ return ''; } }
function rcptLabel(s){
  if (!s) return '⏳ בודק אם נשלחה…';
  const by = (s.by && s.by !== 'bot' && s.by !== 'history') ? ' (נשלח שוב)' : '';
  const okText = s.status==='read' ? '✅ נשלחה ונקראה' : s.status==='delivered' ? '✅ נמסרה ללקוח' : null;
  if (s.state === 'pending') return (okText || '⏳ בדרך ללקוח…') + by + rcptWhen(s.at);
  if (s.state === 'sent') return (okText || '✅ נשלחה ללקוח') + by + rcptWhen(s.at);
  if (s.state === 'failed') return '❌ השליחה נכשלה' + (s.err ? ' (' + s.err + ')' : '') + rcptWhen(s.at);
  if (s.state === 'unknown') return 'ℹ️ הופקה (לפני המעקב — אין פירוט שליחה)';
  if (s.state === 'error') return '⚠️ לא ניתן לבדוק כרגע';
  return '⚠️ עוד לא נשלחה ללקוח';
}
function rcptBadge(s){
  if (!s) return '🧾';
  if (s.state==='pending') return '🧾⏳';
  if (s.state==='sent') return s.status==='read' ? '🧾✅✅' : '🧾✅';
  if (s.state==='failed') return '🧾❌';
  if (s.state==='none') return '🧾⚠️';
  return '🧾';
}
function rcptPaint(id){
  const el = document.getElementById('rcpt-'+id); if (el) el.textContent = rcptLabel(_rcpt[id]);
  document.querySelectorAll('[data-rcpt="'+id+'"]').forEach(b => { b.textContent = rcptBadge(_rcpt[id]); });
}
async function loadReceiptStatus(ids){
  ids = (ids||[]).filter(Boolean); if (!ids.length) return;
  if (!accessToken) { ids.forEach(rcptPaint); return; }
  try {
    const r = await fetch(RECEIPT_API + '/status?ids=' + encodeURIComponent(ids.join(',')), { headers: { Authorization: 'Bearer ' + accessToken } });
    if (!r.ok) throw new Error('http ' + r.status);
    const d = await r.json(); Object.assign(_rcpt, d.status || {});
  } catch (e) { console.warn('receipt status', e); ids.forEach(id => { if (!_rcpt[id]) _rcpt[id] = { state: 'error' }; }); }
  ids.forEach(rcptPaint);
}
// אחרי כל רינדור: משלימים סטטוס להזמנות עם קבלה שעדיין לא נבדקו (בקשה אחת מרוכזת)
function queueReceiptStatus(){
  clearTimeout(_rcptQueueTimer);
  _rcptQueueTimer = setTimeout(() => {
    if (!db || !db.orders || !accessToken) return;
    const ids = db.orders.filter(o => o.receiptUrl && !_rcpt[o.id]).map(o => o.id).slice(0, 60);
    if (ids.length) loadReceiptStatus(ids);
  }, 800);
}
async function resendReceipt(id){
  if (!accessToken) { alert('צריך להתחבר עם גוגל כדי לשלוח'); return; }
  const o = db.orders.find(x => x.id === id); if (!o || !o.receiptUrl) return;
  if (!confirm('לשלוח שוב את הקבלה ל-' + o.name + ' בוואטסאפ (' + o.phone + ')?')) return;
  const el = document.getElementById('rcpt-'+id); if (el) el.textContent = '⏳ שולח…';
  try {
    const r = await fetch(RECEIPT_API + '/resend', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + accessToken }, body: JSON.stringify({ orderId: id }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.ok) {
      const why = { already_pending: 'כבר בדרך ללקוח', cooldown: 'נשלחה ממש עכשיו — לחכות 2 דקות', no_receipt: 'אין קבלה להזמנה הזו', no_phone: 'אין טלפון בהזמנה', no_template: 'תבנית הקבלה לא מאושרת בוואטסאפ', order_not_found: 'ההזמנה לא נמצאה בגיליון', unauthorized: 'אין הרשאה' }[d.error] || d.error || ('שגיאה ' + r.status);
      toast('לא נשלח: ' + why, 'err'); await loadReceiptStatus([id]); return;
    }
    toast('הקבלה נשלחה ללקוח 📤', 'ok');
    _rcpt[id] = { state: 'pending', status: 'queued', at: Date.now(), by: 'dashboard' }; rcptPaint(id);
    [8000, 30000, 150000].forEach(ms => setTimeout(() => loadReceiptStatus([id]), ms));
  } catch (e) { toast('השליחה נכשלה (רשת)', 'err'); await loadReceiptStatus([id]); }
}

/* ============ תשלום: כפתור אחד במקום תיבת סימון ============ */
// "סמן כשולם" פעיל רק אחרי בחירת אמצעי תשלום. הסימון עצמו = אותן שתי עמודות בגיליון כמו קודם (paid + paymentMethod);
// הבוט מזהה תוך 2 דקות ומפיק+שולח קבלה. "ביטול" מחזיר ל"לא שולם" (קבלה שכבר יצאה לא מתבטלת).
async function onPayMethodChange(id, method){
  await setOrderPaymentMethod(id, method);
  showOrder(id);
}
async function markPaid(id){
  const o = db.orders.find(x => x.id === id); if (!o) return;
  if (!o.paymentMethod) { toast('בחרי אמצעי תשלום קודם', 'err'); return; }
  if (await setOrderPaid(id, true)) toast('סומן כשולם · הקבלה תישלח ללקוח תוך 2 דקות', 'ok');
}
async function unmarkPaid(id){
  const o = db.orders.find(x => x.id === id); if (!o) return;
  if (!confirm('לבטל את סימון התשלום? ההזמנה תחזור ל"לא שולם".' + (o.receiptUrl ? '\n(קבלה שכבר הופקה נשארת ברווחית.)' : ''))) return;
  await setOrderPaid(id, false);
}

/* ============ לוח הזמנות: מיון לפי מועד, תגי יום, "נמסר" רק 3 ימים + היסטוריה ============ */
const DELIVERED_DAYS_ON_BOARD = 3; // כמה ימים אחורה "נמסר" נשאר על הלוח; השאר בהיסטוריה
function dayTag(o){
  const today = todayStr();
  if (!o.date) return '';
  if (o.status === 'delivered') return '';
  if (o.date < today) return '<span class="tagday late">באיחור</span>';
  if (o.date === today) return '<span class="tagday today">היום</span>';
  if (o.date === addDaysStr(today, 1)) return '<span class="tagday tomorrow">מחר</span>';
  return '';
}
// מיון לעבודה: קודם לפי תאריך מבוקש (הקרוב למעלה; בלי תאריך בסוף), ואז לפי זמן ההזמנה
function sortByDue(a, b){
  const da = a.date || '9999-99-99', dbb = b.date || '9999-99-99';
  if (da !== dbb) return da < dbb ? -1 : 1;
  // באותו יום: לפי שעת האיסוף/משלוח שהלקוח ביקש (הזמנה בלי שעה — בסוף היום)
  const ta = a.time || '99:99', tb = b.time || '99:99';
  if (ta !== tb) return ta < tb ? -1 : 1;
  return String(a.createdAt||'').localeCompare(String(b.createdAt||''));
}
// "נמסר" שנשאר על הלוח: נמסר/מועד ב-3 הימים האחרונים (או עתידי)
function recentDelivered(o){
  const cut = addDaysStr(todayStr(), -DELIVERED_DAYS_ON_BOARD);
  const upd = String(o.updatedAt||'').slice(0,10);
  return (o.date && o.date >= cut) || (upd && upd >= cut);
}
function renderKanban() {
  const k = document.getElementById('kanban');
  k.innerHTML = STATUSES.map(s => {
    let ords = db.orders.filter(o => o.status === s.id).slice().sort(sortByDue);
    let hidden = 0;
    if (s.id === 'delivered') {
      const all = ords;
      ords = all.filter(recentDelivered).sort((a,b)=>sortByDue(b,a)); // האחרונים למעלה
      hidden = all.length - ords.length;
    }
    const sum = ords.reduce((t,o)=>t+orderTotal(o),0);
    return `<div class="kcol" data-status="${s.id}" ondragover="event.preventDefault();this.classList.add('drag-over')" ondragleave="this.classList.remove('drag-over')" ondrop="dropOrder(event,'${s.id}')">
      <h3>${s.label} <span>${s.id==='delivered' ? `<span class="count" title="מוצגים ${ords.length} מתוך ${hidden+ords.length}">${ords.length} / ${hidden+ords.length}</span>` : `<span class="count">${ords.length}</span> <span class="sum">₪${Math.round(sum)}</span>`}</span></h3>
      ${ords.map(o => kanbanCard(o)).join('')}
      ${s.id==='delivered' ? `<button class="kfoot" onclick="switchTab('history')">🗂️ היסטוריה מלאה (${hidden + ords.length})</button>` : ''}
    </div>`;
  }).join('');
}

/* ============ היסטוריית הזמנות: טבלה + חיפוש + סינון ============ */
function renderHistory(){
  const el = document.getElementById('histList'); if (!el) return;
  const q = (document.getElementById('histSearch')?.value||'').trim().toLowerCase();
  const pf = document.getElementById('histPaid')?.value || '';
  let list = db.orders.filter(o => o.status === 'delivered');
  if (pf === 'paid') list = list.filter(o => o.paid);
  if (pf === 'unpaid') list = list.filter(o => !o.paid);
  if (q) list = list.filter(o => (o.name||'').toLowerCase().includes(q) || (o.phone||'').includes(q) || (o.items||'').toLowerCase().includes(q));
  list.sort((a,b)=>sortByDue(b,a));
  const total = list.reduce((t,o)=>t+orderTotal(o),0);
  const unpaid = list.filter(o=>!o.paid).length;
  if (!list.length) { el.innerHTML = '<div style="text-align:center;padding:40px;color:var(--mute)">אין הזמנות שנמסרו</div>'; return; }
  el.innerHTML = `<div class="hist-sum">${list.length} הזמנות · ₪${Math.round(total)}${unpaid?` · <span style="color:var(--err)">${unpaid} חוב פתוח</span>`:''}</div>
  <div style="overflow-x:auto"><table><thead><tr><th>תאריך</th><th>לקוח</th><th>טלפון</th><th>פריטים</th><th>מסירה</th><th>סה״כ</th><th>תשלום</th><th>קבלה</th></tr></thead><tbody>
  ${list.map(o=>`<tr class="hist-row" onclick="showOrder('${o.id}')">
    <td>${esc(o.date||'—')}</td><td><strong>${esc(o.name)}</strong></td><td>${esc(fmtPhone(o.phone))}</td>
    <td style="max-width:320px">${esc((o.items||'').slice(0,70))}${(o.items||'').length>70?'…':''}</td>
    <td>${o.fulfillment==='delivery'?'🚚':'🏠'}</td><td>₪${Math.round(orderTotal(o))}</td>
    <td>${o.paid?`<span style="color:var(--ok);font-weight:600">שולם${o.paymentMethod?' · '+esc(o.paymentMethod):''}</span>`:'<span style="color:var(--err);font-weight:600">חוב פתוח</span>'}</td>
    <td>${o.receiptUrl?`<a href="${esc(o.receiptUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">📄 ${esc(rcptNumber(o.receiptUrl))}</a>`:'—'}</td>
  </tr>`).join('')}</tbody></table></div>`;
}

/* ============ כרטיס לקוח: פרטים + כל ההזמנות שלו ============ */
function showCustCard(id){
  const c = db.customers.find(x => x.id === id); if (!c) return;
  const ords = db.orders.filter(o => o.customerId === c.id).sort((a,b)=>sortByDue(b,a));
  const total = ords.reduce((t,o)=>t+orderTotal(o),0);
  const unpaid = ords.filter(o=>!o.paid);
  const first = ords.length ? ords.reduce((m,o)=> (o.createdAt && o.createdAt < m) ? o.createdAt : m, ords[0].createdAt||'') : '';
  document.getElementById('ccTitle').textContent = c.name;
  document.getElementById('ccBody').innerHTML = `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 14px;margin-bottom:14px;font-size:14px">
      <div><strong>טלפון:</strong> <a href="tel:${esc(c.phone)}">${esc(fmtPhone(c.phone))}</a></div>
      <div><strong>כתובת:</strong> ${esc(c.address||'—')}</div>
      <div><strong>אלרגיות:</strong> ${esc(c.allergies||'—')}</div>
      <div><strong>לקוח/ה מאז:</strong> ${first ? fmtDateTime(first).split(',')[0] : '—'}</div>
      <div><strong>עדכונים בוואטסאפ:</strong> ${c.updatesAt?'💛 מאושר/ת מ-'+fmtDay(c.updatesAt)+' ('+esc(updSourceLabel(c.updatesSource))+')':'לא מאושר/ת'}</div>
      ${c.notes?`<div style="grid-column:span 2;background:#fff3e0;padding:8px 10px;border-radius:8px"><strong>הערות:</strong> ${esc(c.notes)}</div>`:''}
    </div>
    <div class="ccstats">
      <div class="ccstat"><div class="v">${ords.length}</div><div class="l">הזמנות</div></div>
      <div class="ccstat"><div class="v">₪${Math.round(total)}</div><div class="l">סה״כ קנה/תה</div></div>
      <div class="ccstat ${unpaid.length?'bad':''}"><div class="v">${unpaid.length}</div><div class="l">חוב פתוח</div></div>
    </div>
    ${ords.length ? `<div style="overflow-x:auto"><table><thead><tr><th>תאריך</th><th>פריטים</th><th>מסירה</th><th>סה״כ</th><th>תשלום</th><th>קבלה</th></tr></thead><tbody>
    ${ords.map(o=>`<tr class="hist-row" onclick="closeModal('custCardModal');showOrder('${o.id}')">
      <td>${esc(o.date||'—')}</td><td style="max-width:300px">${esc((o.items||'').slice(0,60))}${(o.items||'').length>60?'…':''}</td>
      <td>${o.fulfillment==='delivery'?'🚚':'🏠'}</td><td>₪${Math.round(orderTotal(o))}</td>
      <td>${o.paid?`<span style="color:var(--ok);font-weight:600">שולם</span>`:'<span style="color:var(--err);font-weight:600">חוב</span>'}</td>
      <td>${o.receiptUrl?`<a href="${esc(o.receiptUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">📄 ${esc(rcptNumber(o.receiptUrl))}</a>`:'—'}</td>
    </tr>`).join('')}</tbody></table></div>` : '<div style="text-align:center;padding:24px;color:var(--mute)">עדיין אין הזמנות ללקוח/ה</div>'}
    <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:14px">
      <button class="btn btn-s" onclick="closeModal('custCardModal');editCust('${c.id}')">✏️ עריכת פרטים</button>
      <a class="btn btn-s" href="https://wa.me/${waPhone(c.phone)}" target="_blank" rel="noopener">📱 לשיחת וואטסאפ עם הלקוח/ה</a>
    </div>`;
  document.getElementById('custCardModal').classList.add('show');
}

/* ============ "עדכני אותי כשחוזר" — מי מחכה למה ============ */
// הלקוחות נרשמים באתר (לשונית Waitlist בגיליון). הבוט שולח להם ברגע שהמוצר חוזר למלאי.
const WAIT_MAX_DAYS = 90; // כמו בבוט (WAITLIST_AGE_LIMIT): אחרי 90 יום ההרשמה פגה ולא נשלחת הודעה
function waitDays(w){ const t = Date.parse(w.createdAt||''); return isNaN(t) ? null : Math.max(0, Math.floor((Date.now()-t)/86400000)); }
function allWaiting(){ return (db.waitlist||[]).filter(w => !String(w.notifiedAt||'').trim()); }
function waitersFor(productId){
  return allWaiting().filter(w => String(w.productId)===String(productId));
}
function waitBadge(productId){
  const n = waitersFor(productId).length;
  if (!n) return '';
  return ` <button class="wait-badge" onclick="event.stopPropagation();showWaiters('${productId}')" title="לקוחות שממתינים שהמוצר יחזור">🔔 ${n} ממתינים</button>`;
}
// למה עדיין מחכים: המוצר מוסתר מהאתר / אזל / כבר זמין (ההודעה תצא בסבב הקרוב של הבוט).
function waitProductState(p){
  if (!p) return 'המוצר נמחק מהרשימה';
  const flavors = parseFlavors(p.flavors, p.qty);
  const total = flavors.length ? flavorsTotalQty(flavors) : (Number(p.qty)||0);
  if (!p.published) return 'המוצר מוסתר מהאתר';
  if (total <= 0) return 'המוצר אזל';
  return 'המוצר זמין — ההודעה תישלח בדקות הקרובות';
}
// כרטיס במסך הראשי: מופיע רק כשמישהו מחכה, כדי שלא יתפספס (עד 19.11.2026 זה נראה רק בשורת המוצר).
function renderWaitSummary(){
  const el = document.getElementById('waitCard'); if (!el) return;
  const waiting = allWaiting();
  if (!waiting.length) { el.style.display = 'none'; el.innerHTML = ''; return; }
  const byProd = {};
  waiting.forEach(w => { (byProd[w.productId] = byProd[w.productId] || []).push(w); });
  const rows = Object.keys(byProd).map(pid => {
    const list = byProd[pid];
    const p = (db.products||[]).find(x=>String(x.id)===String(pid));
    const name = (p&&p.name) || list[0].productName || pid;
    const oldest = Math.max.apply(null, list.map(w => waitDays(w)||0));
    const soon = oldest >= WAIT_MAX_DAYS - 14;
    return `<div style="padding:10px 0;border-bottom:1px solid #f0e0d0;display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap">
      <div><strong>${esc(name)}</strong> · ${list.length===1?'1 ממתין/ה':list.length+' ממתינים'}
        <div style="font-size:12px;color:var(--mute);margin-top:2px">${esc(waitProductState(p))} · ההמתנה הארוכה ביותר: ${oldest} ימים${soon?` · <span style="color:var(--warn)">ההרשמה פגה אחרי ${WAIT_MAX_DAYS} יום</span>`:''}</div></div>
      <button class="btn btn-s" style="padding:6px 12px;font-size:13px" onclick="showWaiters('${esc(pid)}')">פרטים</button>
    </div>`;
  }).join('');
  el.innerHTML = `<h3 style="margin-bottom:6px;color:var(--ink)">🔔 ממתינים שמוצר יחזור (${waiting.length})</h3>${rows}
    <div style="margin-top:10px;font-size:12px;color:var(--mute)">ההודעה נשלחת לבד ברגע שהמוצר חוזר למלאי ומפורסם באתר. אחרי ${WAIT_MAX_DAYS} יום ההרשמה פגה בלי הודעה.</div>`;
  el.style.display = '';
}
function showWaiters(productId){
  const p = (db.products||[]).find(x=>String(x.id)===String(productId));
  const waiting = waitersFor(productId);
  const done = (db.waitlist||[]).filter(w => String(w.productId)===String(productId) && String(w.notifiedAt||'').trim());
  const notified = done.filter(w => !/^(removed|expired)$/.test(String(w.status||'')));
  document.getElementById('wlTitle').textContent = 'ממתינים: ' + ((p&&p.name)||(waiting[0]&&waiting[0].productName)||(done[0]&&done[0].productName)||productId);
  const doneLabel = w => {
    const d = esc(String(w.notifiedAt||'').slice(0,10)), st = String(w.status||'');
    if (st==='removed') return `<span style="color:var(--mute)">🚫 הוסר ${d}</span>`;
    if (st==='expired') return `<span style="color:var(--mute)">⌛ פג אחרי ${WAIT_MAX_DAYS} יום</span>`;
    return `<span style="color:var(--ok)">✅ עודכן ${d}</span>`;
  };
  const rows = (list, isDone) => list.map(w=>{
    const days = waitDays(w);
    return `<tr>
      <td>${esc(fmtPhone(w.phone))}</td>
      <td>${esc(w.name||'—')}</td>
      <td>${esc(String(w.createdAt||'').slice(0,10))}</td>
      <td>${isDone?doneLabel(w):`<span style="color:var(--warn)">⏳ ממתין${days!=null?' · '+days+' ימים':''}</span>`}</td>
      <td style="white-space:nowrap"><a class="btn btn-s" style="padding:4px 10px;font-size:12px" href="https://wa.me/${waPhone(w.phone)}" target="_blank" rel="noopener">📱</a>${isDone?'':` <button class="btn btn-d" style="padding:4px 10px;font-size:12px" onclick="removeWaiter('${esc(w.id)}')" title="להסיר מרשימת ההמתנה — לא תישלח הודעה">הסרה</button>`}</td>
    </tr>`;
  }).join('');
  document.getElementById('wlBody').innerHTML = (waiting.length||done.length)
    ? `<div style="font-size:14px;color:var(--ink2);margin-bottom:10px">${waiting.length} ממתינים · ${notified.length} כבר עודכנו</div>
       <div style="overflow-x:auto"><table><thead><tr><th>טלפון</th><th>שם</th><th>נרשמ/ה</th><th>סטטוס</th><th></th></tr></thead>
       <tbody>${rows(waiting,false)}${rows(done,true)}</tbody></table></div>
       <div style="margin-top:12px;font-size:13px;color:var(--mute)">ההודעה נשלחת אוטומטית ברגע שהכמות תעודכן מעל 0 והמוצר מפורסם. אחרי ${WAIT_MAX_DAYS} יום ההרשמה פגה בלי הודעה. "הסרה" — למי שכבר עודכן בדרך אחרת, או כשהמוצר לא חוזר.</div>`
    : '<div style="text-align:center;padding:30px;color:var(--mute)">אין ממתינים למוצר הזה</div>';
  document.getElementById('waitModal').classList.add('show');
}
// הסרה מרשימת ההמתנה: השורה נשארת בגיליון (לתיעוד) ומסומנת removed — הבוט מפסיק לחכות לה ולא שולח הודעה.
async function removeWaiter(id){
  const idx = (db.waitlist||[]).findIndex(w => String(w.id)===String(id));
  if (idx < 0) return;
  const w = db.waitlist[idx];
  if (!confirm('להסיר את ' + fmtPhone(w.phone) + ' מרשימת ההמתנה ל"' + (w.productName||'') + '"?\nלא תישלח אליו/ה הודעה כשהמוצר יחזור.')) return;
  const ok = await ensureToken();
  if (!ok || !accessToken) { needRelogin('ההסרה'); return; }
  setSync('syncing','שומר...');
  try {
    if (typeof gapi !== 'undefined' && gapi.client) gapi.client.setToken({access_token: accessToken});
    const rowNum = idx + 2;
    // מוודאים שהשורה בגיליון היא עדיין אותה הרשמה (שורות יכלו לזוז מאז הטעינה) — אחרת לא נוגעים בכלום.
    const cur = await readRange('Waitlist!A'+rowNum+':G'+rowNum);
    const r = (cur && cur[0]) || [];
    if (String(r[0]||'') !== String(w.id)) { setSync('err','הרשימה השתנתה'); alert('רשימת ההמתנה השתנתה מאז שנטענה. לחצי "סנכרון" ונסי שוב.'); return; }
    if (String(r[6]||'').trim()) { setSync('ok','מסונכרן'); toast('ההרשמה הזו כבר נסגרה','ok'); await syncAll(); return; }
    const now = new Date().toISOString();
    await gapi.client.sheets.spreadsheets.values.update({ spreadsheetId: SHEET_ID, range: 'Waitlist!G'+rowNum+':H'+rowNum, valueInputOption:'RAW', resource:{ values:[[now,'removed']] } });
    w.notifiedAt = now; w.status = 'removed';
    saveCache(); setSync('ok','מסונכרן'); toast('הוסר מרשימת ההמתנה','ok');
    renderToday(); renderProducts(); showWaiters(w.productId);
  } catch(e) { console.error(e); setSync('err','שגיאת שמירה'); alert('ההסרה נכשלה (אולי תקלת רשת). נסי שוב.'); }
}

/* ============ עדכונים בוואטסאפ למאושרים ============ */
// מי אישר/ה: עמודות I/J בלשונית Customers (updatesAt, updatesSource). נכנסים לרשימה רק ביוזמת הלקוח —
// תיבת הסימון בהזמנה באתר, "כן" בוואטסאפ ל-054 — או בסימון של קרן כאן. "הסר" בוואטסאפ מוציא מהרשימה לבד.
// השליחה עצמה: הבוט בשרת (תבנית "עדכון" מאושרת ב-Meta), רק בלחיצה של קרן, לא יותר מפעם בשבוע. שום שליחה אוטומטית.
function optinCustomers(){ return (db.customers||[]).filter(c => String(c.updatesAt||'').trim()); }
function fmtDay(iso){ if(!iso) return '—'; const d=new Date(iso); if(isNaN(d)) return esc(String(iso).slice(0,10)); try{ return d.toLocaleDateString('he-IL',{timeZone:'Asia/Jerusalem',day:'2-digit',month:'2-digit',year:'numeric'}); }catch(e){ return esc(String(iso).slice(0,10)); } }
function updSourceLabel(s){ return ({site:'אתר',whatsapp:'וואטסאפ',dashboard:'קרן'})[s]||(s||''); }
function updBadge(c){ return String(c.updatesAt||'').trim() ? `<span class="upd-badge on" title="מקור: ${esc(updSourceLabel(c.updatesSource))}">💛 ${fmtDay(c.updatesAt)} · ${esc(updSourceLabel(c.updatesSource))}</span>` : '<span class="upd-badge">—</span>'; }
function renderUpdCount(){ const el=document.getElementById('updCount'); if(el) el.textContent='💛 '+optinCustomers().length+' מאושרים לעדכונים'; }
async function setCustomerUpdates(id, on){
  const idx = db.customers.findIndex(x=>x.id===id); if (idx<0) return;
  const c = db.customers[idx];
  if (!confirm(on ? 'לסמן את '+c.name+' כמאושר/ת לקבלת עדכונים בוואטסאפ?\n(רק אם ביקש/ה במפורש)' : 'להסיר את '+c.name+' מרשימת העדכונים?')) return;
  const ok = await ensureToken();
  if (!(ok && accessToken)) { needRelogin('אישור העדכונים'); return; }
  const now = new Date().toISOString();
  try {
    setSync('syncing','שומר...');
    await ensureGapi();
    // איתור לפי מזהה הלקוח — אישור לדיוור לא נרשם בטעות על לקוח אחר.
    const row = await rowOf('Customers', c.id, idx);
    if (row < 0) { await rowGone('הלקוח'); return; }
    await writeCells('Customers', row, on ? { I: now, J: 'dashboard' } : { I: '', J: '' });
    c.updatesAt = on ? now : ''; c.updatesSource = on ? 'dashboard' : '';
    saveCache(); renderCustomers(); setSync('ok','מסונכרן'); toast(on?'סומן/ה כמאושר/ת לעדכונים':'הוסר/ה מרשימת העדכונים','ok');
  } catch(e){ console.error('setCustomerUpdates', e); setSync('err','שגיאת שמירה'); alert('לא נשמר (' + gErr(e) + '). נסי שוב.'); }
}

// ── שליחת "עדכון" (דרך הבוט) ──
// המסגרת הקבועה = בדיוק גוף התבנית "carmel_update_v1" שאושרה ב-Meta. הטקסט של קרן נכנס במקום {{2}}.
function bcFrame(name, text){ return 'היי '+name+' 💛\nעדכון מקרן אפייה ביתית:\n'+text+'\nלהזמנות באתר: carmeldevries.co.il\nלהפסקת העדכונים השיבו "הסר"'; }
function bcClean(t){ return String(t||'').replace(/\r/g,'').replace(/\s*\n+\s*/g,' ').replace(/\t/g,' ').replace(/ {2,}/g,' ').trim(); }
let bcStatus = null;
async function bcFetchStatus(){
  const r = await fetch(RECEIPT_API + '/broadcast/status', { headers: { Authorization: 'Bearer ' + accessToken } });
  if (!r.ok) throw new Error('status '+r.status);
  return r.json();
}
async function showBroadcast(){
  document.getElementById('bcCount').textContent = optinCustomers().length;
  document.getElementById('bcResult').innerHTML = '';
  document.getElementById('bcStatus').textContent = 'בודק מול הבוט...';
  document.getElementById('bcSend').disabled = true;
  bcPreview();
  document.getElementById('bcModal').classList.add('show');
  const ok = await ensureToken();
  if (!(ok && accessToken)) { setSyncRelogin(); document.getElementById('bcStatus').textContent = 'ההתחברות לגוגל פגה — סגרי את החלון, לחצי על התג האדום למעלה כדי להתחבר, ונסי שוב.'; return; }
  try { bcStatus = await bcFetchStatus(); } catch(e) { document.getElementById('bcStatus').textContent = 'הבוט לא זמין כרגע ('+e.message+'). נסי שוב בעוד דקה.'; return; }
  bcRenderStatus();
}
function bcRenderStatus(){
  const s = bcStatus || {}; const el = document.getElementById('bcStatus'); const btn = document.getElementById('bcSend');
  const n = optinCustomers().length;
  const lines = [];
  if (s.last) lines.push('נשלח לאחרונה: '+fmtDateTime(new Date(s.last.at).toISOString())+' · '+(s.last.total||0)+' נמענים · הגיעו '+(s.last.sent||0)+(s.last.failed?' · נכשלו '+s.last.failed:'')+(s.last.pending?' · בדרך '+s.last.pending:''));
  else lines.push('עדיין לא נשלח אף עדכון.');
  if (s.template !== 'approved') lines.push('⏳ התבנית "עדכון" עדיין לא אושרה ב-Meta ('+(s.template||'?')+'). אפשר להכין טקסט; השליחה תיפתח כשתאושר.');
  else if (Date.now() < (s.nextAllowedAt||0)) lines.push('🔒 נעילה שבועית: אפשר לשלוח שוב ב-'+fmtDateTime(new Date(s.nextAllowedAt).toISOString()));
  else if (!n) lines.push('אין עדיין מאושרים — אין למי לשלוח.');
  else lines.push('✅ אפשר לשלוח עכשיו ל-'+n+' מאושרים.');
  el.innerHTML = lines.map(l=>'<div>'+esc(l)+'</div>').join('');
  btn.disabled = !(s.canSend && n);
}
function bcPreview(){
  const t = bcClean(document.getElementById('bcText').value);
  document.getElementById('bcLen').textContent = t.length + ' / 700';
  document.getElementById('bcPreview').textContent = bcFrame('שרה', t || '(כאן יופיע הטקסט שלך)');
}
async function bcSend(){
  const t = bcClean(document.getElementById('bcText').value);
  if (t.length < 10) { toast('הטקסט קצר מדי','err'); return; }
  if (t.length > 700) { toast('הטקסט ארוך מדי (עד 700 תווים)','err'); return; }
  const n = optinCustomers().length;
  if (!confirm('לשלוח את העדכון עכשיו ל-'+n+' לקוחות מאושרים?\nאי אפשר לבטל אחרי השליחה, והשליחה הבאה תיפתח רק בעוד שבוע.')) return;
  const btn = document.getElementById('bcSend'); btn.disabled = true; btn.textContent = 'שולח...';
  try {
    const r = await fetch(RECEIPT_API + '/broadcast', { method:'POST', headers:{ 'Content-Type':'application/json', Authorization:'Bearer '+accessToken }, body: JSON.stringify({ text: t }) });
    const d = await r.json().catch(()=>({}));
    if (d.ok) {
      document.getElementById('bcResult').innerHTML = '<div style="color:var(--ok);font-weight:600">📣 יצא לדרך: '+d.queued+' מתוך '+d.total+' בתור לשליחה'+(d.failed?' · '+d.failed+' נכשלו':'')+'. סטטוס המסירה מתעדכן כאן בדקות הקרובות.</div>';
      document.getElementById('bcText').value=''; bcPreview();
      let tries=0; const iv=setInterval(async()=>{ tries++; try{ bcStatus=await bcFetchStatus(); bcRenderStatus(); }catch(e){} if(tries>=12) clearInterval(iv); }, 10000);
    } else {
      const msg = ({too_soon:'נעילה שבועית — עדיין מוקדם לשלוח שוב', template_not_approved:'התבנית עדיין לא אושרה ב-Meta', no_template:'התבנית לא מוגדרת בבוט', no_recipients:'אין מאושרים', too_many:'יותר מדי נמענים לשליחה אחת', sheet_unreachable:'הגיליון לא נגיש כרגע (הסקריפט לא עודכן?)', text_too_short:'הטקסט קצר מדי', text_too_long:'הטקסט ארוך מדי', unauthorized:'אין הרשאה'})[d.error] || (d.error||('שגיאה '+r.status));
      document.getElementById('bcResult').innerHTML = '<div style="color:var(--err);font-weight:600">לא נשלח: '+esc(msg)+'</div>';
    }
  } catch(e){ document.getElementById('bcResult').innerHTML = '<div style="color:var(--err)">תקלת רשת: '+esc(e.message)+'</div>'; }
  btn.textContent = '📣 שליחה למאושרים';
  try { bcStatus = await bcFetchStatus(); bcRenderStatus(); } catch(e){ btn.disabled=false; }
}
