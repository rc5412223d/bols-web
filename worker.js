var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
import { DurableObject } from "cloudflare:workers";
var SITE_URL = "https://bols.dpdns.org";
var AUTH_URL = "https://auth.bols.dpdns.org";
var GOOGLE_CLIENT_ID = "116195906546-f0jedu70ki81v0onu93t60d4otc0dtpb.apps.googleusercontent.com";
var GOOGLE_CALLBACK = `${AUTH_URL}/auth/callback`;
var COOKIE_DOMAIN = ".bols.dpdns.org";
var SUPABASE_BUCKET = "attachments";
var MAX_UPLOAD_SIZE = 25 * 1024 * 1024;
var CHANNELS = {
  server: "\u4F3A\u670D\u5668\u804A\u5929",
  litematica: "Litematica",
  announcement: "\u516C\u544A"
};
var MAX_MESSAGE_LENGTH = 2e3;
var MAX_HISTORY = 500;
function corsHeaders(origin) {
  const allowedOrigin = origin === SITE_URL ? SITE_URL : SITE_URL;
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin"
  };
}
__name(corsHeaders, "corsHeaders");
function json(data, status = 200, origin = SITE_URL) {
  return new Response(
    JSON.stringify(data),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        ...corsHeaders(origin)
      }
    }
  );
}
__name(json, "json");
function withCors(response, origin = SITE_URL) {
  const headers = new Headers(
    response.headers
  );
  for (const [key, value] of Object.entries(
    corsHeaders(origin)
  )) {
    headers.set(
      key,
      value
    );
  }
  return new Response(
    response.body,
    {
      status: response.status,
      statusText: response.statusText,
      headers
    }
  );
}
__name(withCors, "withCors");
function serializeCookie(name, value, options = {}) {
  let cookie = `${name}=${encodeURIComponent(value)}`;
  if (options.maxAge !== void 0) {
    cookie += `; Max-Age=${options.maxAge}`;
  }
  if (options.domain) {
    cookie += `; Domain=${options.domain}`;
  }
  cookie += `; Path=${options.path || "/"}`;
  if (options.httpOnly) {
    cookie += "; HttpOnly";
  }
  if (options.secure) {
    cookie += "; Secure";
  }
  if (options.sameSite) {
    cookie += `; SameSite=${options.sameSite}`;
  }
  return cookie;
}
__name(serializeCookie, "serializeCookie");
function parseCookies(request) {
  const header = request.headers.get("Cookie") || "";
  const cookies = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) {
      continue;
    }
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try {
      cookies[key] = decodeURIComponent(
        value
      );
    } catch {
      cookies[key] = value;
    }
  }
  return cookies;
}
__name(parseCookies, "parseCookies");
function base64urlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(
      byte
    );
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
__name(base64urlEncode, "base64urlEncode");
function base64urlDecode(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padding = normalized.length % 4 === 0 ? "" : "=".repeat(
    4 - normalized.length % 4
  );
  const binary = atob(
    normalized + padding
  );
  const bytes = new Uint8Array(
    binary.length
  );
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
__name(base64urlDecode, "base64urlDecode");
function utf8Encode(value) {
  return new TextEncoder().encode(value);
}
__name(utf8Encode, "utf8Encode");
function utf8Decode(bytes) {
  return new TextDecoder().decode(bytes);
}
__name(utf8Decode, "utf8Decode");
async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    utf8Encode(secret),
    {
      name: "HMAC",
      hash: "SHA-256"
    },
    false,
    ["sign", "verify"]
  );
}
__name(importHmacKey, "importHmacKey");
async function hmacSign(value, secret) {
  const key = await importHmacKey(
    secret
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    utf8Encode(value)
  );
  return base64urlEncode(
    new Uint8Array(
      signature
    )
  );
}
__name(hmacSign, "hmacSign");
async function hmacVerify(value, signature, secret) {
  try {
    const key = await importHmacKey(
      secret
    );
    return await crypto.subtle.verify(
      "HMAC",
      key,
      base64urlDecode(
        signature
      ),
      utf8Encode(value)
    );
  } catch {
    return false;
  }
}
__name(hmacVerify, "hmacVerify");
async function createSession(user, secret) {
  const now = Date.now();
  const payload = {
    sub: user.sub || "",
    email: user.email || "",
    name: user.name || "",
    picture: user.picture || "",
    iat: now,
    exp: now + 7 * 24 * 60 * 60 * 1e3,
    authMethod: user.authMethod || "google",
    authAt: now
  };
  const body = base64urlEncode(
    utf8Encode(
      JSON.stringify(
        payload
      )
    )
  );
  const signature = await hmacSign(
    body,
    secret
  );
  return `${body}.${signature}`;
}
__name(createSession, "createSession");
async function readSession(request, secret) {
  if (!secret) {
    return null;
  }
  const cookies = parseCookies(
    request
  );
  const authorization = request.headers.get("Authorization") || "";
  const bearer = authorization.match(/^Bearer\s+(.+)$/i);
  const token = cookies.session || (bearer ? bearer[1] : "");
  if (!token) {
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }
  const [
    body,
    signature
  ] = parts;
  const valid = await hmacVerify(
    body,
    signature,
    secret
  );
  if (!valid) {
    return null;
  }
  try {
    const payload = JSON.parse(
      utf8Decode(
        base64urlDecode(
          body
        )
      )
    );
    if (!payload.exp || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
__name(readSession, "readSession");
function randomString(length = 32) {
  const bytes = new Uint8Array(
    length
  );
  crypto.getRandomValues(
    bytes
  );
  return base64urlEncode(
    bytes
  );
}
__name(randomString, "randomString");

function bolsNormalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}
function bolsValidEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function bolsPublicAccount(user) {
  return {
    sub: String(user.id || ""),
    email: String(user.email || ""),
    name: String(user.name || ""),
    picture: String(user.picture || ""),
    emailVerified: Boolean(user.emailVerified),
    hasPassword: Boolean(user.passwordHash),
    googleLinked: Boolean(user.googleSub),
    googleEmail: String(user.googleEmail || "")
  };
}
function bolsSessionUser(user, authMethod) {
  const verifiedEmail = user.emailVerified ? user.email : (user.googleEmail || "");
  return {
    sub: String(user.id || ""),
    email: String(verifiedEmail || ""),
    name: String(user.name || user.email || "Minecraft 玩家"),
    picture: String(user.picture || ""),
    authMethod
  };
}
async function bolsAuthStore(env, body) {
  const id = env.CHAT_ROOM.idFromName("minecraft-auth-accounts");
  const room = env.CHAT_ROOM.get(id);
  const response = await room.fetch("https://internal/internal/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  let data = {};
  try { data = await response.json(); } catch {}
  return { ...data, status: response.status };
}
async function bolsPasswordHash(password, salt, iterations = 210000) {
  const key = await crypto.subtle.importKey(
    "raw",
    utf8Encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: base64urlDecode(salt), iterations, hash: "SHA-256" },
    key,
    256
  );
  return base64urlEncode(new Uint8Array(bits));
}
function bolsConstantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
async function handlePasswordRegister(request, env, origin) {
  if (!env.SESSION_SECRET) return json({ ok: false, error: "登入服務尚未完成設定。" }, 500, origin);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "資料格式錯誤。" }, 400, origin); }
  const email = bolsNormalizeEmail(body.email);
  const password = String(body.password || "");
  const name = String(body.name || "").trim().slice(0, 40) || email.split("@")[0] || "Minecraft 玩家";
  if (!bolsValidEmail(email)) return json({ ok: false, error: "請輸入有效的 Email。" }, 400, origin);
  if (password.length < 10 || password.length > 128) return json({ ok: false, error: "密碼長度需為 10 至 128 個字元。" }, 400, origin);
  const salt = randomString(16);
  const iterations = 210000;
  const passwordHash = await bolsPasswordHash(password, salt, iterations);
  const user = {
    id: "acct_" + randomString(24),
    email,
    name,
    picture: "",
    emailVerified: false,
    googleSub: "",
    googleEmail: "",
    passwordSalt: salt,
    passwordHash,
    passwordIterations: iterations,
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  const saved = await bolsAuthStore(env, { action: "createPassword", user });
  if (!saved.ok) return json({ ok: false, error: saved.error || "這個 Email 已有帳號，請直接登入。" }, saved.status || 409, origin);
  const sessionUser = bolsSessionUser(saved.user || user, "password");
  const session = await createSession(sessionUser, env.SESSION_SECRET);
  const headers = new Headers({ "Content-Type": "application/json", ...corsHeaders(origin) });
  headers.append("Set-Cookie", serializeCookie("session", session, { maxAge: 7 * 24 * 60 * 60, domain: COOKIE_DOMAIN, path: "/", httpOnly: true, secure: true, sameSite: "Lax" }));
  return new Response(JSON.stringify({ ok: true, session, user: bolsPublicAccount(saved.user || user) }), { status: 201, headers });
}
async function handlePasswordLogin(request, env, origin) {
  if (!env.SESSION_SECRET) return json({ ok: false, error: "登入服務尚未完成設定。" }, 500, origin);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "資料格式錯誤。" }, 400, origin); }
  const email = bolsNormalizeEmail(body.email);
  const password = String(body.password || "");
  if (!bolsValidEmail(email) || !password || password.length > 128) return json({ ok: false, error: "Email 或密碼錯誤。" }, 401, origin);
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const attemptKey = email + ":" + ip;
  const attempt = await bolsAuthStore(env, { action: "attempt", mode: "check", key: attemptKey });
  if (attempt.blocked) return json({ ok: false, error: "登入嘗試次數過多，請 15 分鐘後再試。" }, 429, origin);
  const found = await bolsAuthStore(env, { action: "byEmail", email });
  const user = found.user;
  if (!user || !user.passwordHash || !user.passwordSalt) {
    await bolsAuthStore(env, { action: "attempt", mode: "fail", key: attemptKey });
    return json({ ok: false, error: "Email 或密碼錯誤。" }, 401, origin);
  }
  const iterations = Number(user.passwordIterations || 210000);
  if (iterations < 100000 || iterations > 500000) return json({ ok: false, error: "帳號密碼資料需要管理員檢查。" }, 500, origin);
  const calculated = await bolsPasswordHash(password, user.passwordSalt, iterations);
  if (!bolsConstantTimeEqual(calculated, user.passwordHash)) {
    await bolsAuthStore(env, { action: "attempt", mode: "fail", key: attemptKey });
    return json({ ok: false, error: "Email 或密碼錯誤。" }, 401, origin);
  }
  await bolsAuthStore(env, { action: "attempt", mode: "clear", key: attemptKey });
  const session = await createSession(bolsSessionUser(user, "password"), env.SESSION_SECRET);
  const headers = new Headers({ "Content-Type": "application/json", ...corsHeaders(origin) });
  headers.append("Set-Cookie", serializeCookie("session", session, { maxAge: 7 * 24 * 60 * 60, domain: COOKIE_DOMAIN, path: "/", httpOnly: true, secure: true, sameSite: "Lax" }));
  return new Response(JSON.stringify({ ok: true, session, user: bolsPublicAccount(user) }), { status: 200, headers });
}
async function handleAuthAccount(request, env, origin) {
  const session = await readSession(request, env.SESSION_SECRET);
  if (!session) return json({ ok: false, error: "請先登入。" }, 401, origin);
  const found = await bolsAuthStore(env, { action: "byId", id: session.sub });
  if (!found.user) return json({ ok: false, error: "找不到帳號資料，請重新登入。" }, 404, origin);
  return json({ ok: true, user: bolsPublicAccount(found.user) }, 200, origin);
}
async function handlePasswordChange(request, env, origin) {
  const session = await readSession(request, env.SESSION_SECRET);
  if (!session) return json({ ok: false, error: "請先登入。" }, 401, origin);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "資料格式錯誤。" }, 400, origin); }
  const newPassword = String(body.newPassword || "");
  if (newPassword.length < 10 || newPassword.length > 128) return json({ ok: false, error: "新密碼長度需為 10 至 128 個字元。" }, 400, origin);
  const found = await bolsAuthStore(env, { action: "byId", id: session.sub });
  const user = found.user;
  if (!user) return json({ ok: false, error: "找不到帳號資料，請重新登入。" }, 404, origin);
  const recentGoogleLogin = session.authMethod === "google" && Number(session.authAt || 0) > 0 && Date.now() - Number(session.authAt) < 5 * 60 * 1000;
  if (user.passwordHash && !recentGoogleLogin) {
    const currentPassword = String(body.currentPassword || "");
    const iterations = Number(user.passwordIterations || 210000);
    if (!currentPassword || !bolsConstantTimeEqual(await bolsPasswordHash(currentPassword, user.passwordSalt, iterations), user.passwordHash))
      return json({ ok: false, error: "目前密碼不正確。" }, 401, origin);
  }
  const salt = randomString(16);
  const iterations = 210000;
  const passwordHash = await bolsPasswordHash(newPassword, salt, iterations);
  const updated = await bolsAuthStore(env, { action: "setPassword", id: user.id, salt, passwordHash, iterations });
  if (!updated.ok) return json({ ok: false, error: updated.error || "密碼更新失敗。" }, updated.status || 500, origin);
  return json({ ok: true, user: bolsPublicAccount(updated.user || user) }, 200, origin);
}

async function handleGoogleLinkStartWeb(request, env, origin) {
  const session = await readSession(request, env.SESSION_SECRET);
  if (!session) return json({ ok: false, error: "請先登入。" }, 401, origin);
  const found = await bolsAuthStore(env, { action: "byId", id: session.sub });
  if (!found.user) return json({ ok: false, error: "找不到帳號資料。" }, 404, origin);
  if (found.user.googleSub) return json({ ok: false, error: "這個帳號已連結 Google。" }, 409, origin);
  const ticket = randomString(32);
  const stored = await bolsAuthStore(env, { action: "createTicket", ticket, userId: found.user.id, expiresAt: Date.now() + 10 * 60 * 1000 });
  if (!stored.ok) return json({ ok: false, error: "無法建立 Google 連結。" }, 500, origin);
  return json({ ok: true, url: AUTH_URL + "/auth/google?client=web&link_ticket=" + encodeURIComponent(ticket) }, 200, origin);
}
async function handleGoogleLinkStart(request, env, origin) {
  const session = await readSession(request, env.SESSION_SECRET);
  if (!session) return json({ ok: false, error: "請先登入。" }, 401, origin);
  const found = await bolsAuthStore(env, { action: "byId", id: session.sub });
  if (!found.user) return json({ ok: false, error: "找不到帳號資料，請重新登入。" }, 404, origin);
  if (found.user.googleSub) return json({ ok: false, error: "這個帳號已連結 Google。" }, 409, origin);
  const ticket = randomString(32);
  const stored = await bolsAuthStore(env, { action: "createTicket", ticket, userId: found.user.id, expiresAt: Date.now() + 10 * 60 * 1000 });
  if (!stored.ok) return json({ ok: false, error: "無法建立 Google 連結，請稍後再試。" }, 500, origin);
  return json({ ok: true, url: AUTH_URL + "/auth/google?client=android&link_ticket=" + encodeURIComponent(ticket) }, 200, origin);
}

async function handleLogin(request, env) {
  if (!env.GOOGLE_CLIENT_SECRET) {
    return new Response(
      "Cloudflare Worker \u5C1A\u672A\u8A2D\u5B9A GOOGLE_CLIENT_SECRET\u3002",
      {
        status: 500
      }
    );
  }
  if (!env.SESSION_SECRET) {
    return new Response(
      "Cloudflare Worker \u5C1A\u672A\u8A2D\u5B9A SESSION_SECRET\u3002",
      {
        status: 500
      }
    );
  }
  const state = randomString(32);
  const googleUrl = new URL(
    "https://accounts.google.com/o/oauth2/v2/auth"
  );
  googleUrl.searchParams.set(
    "client_id",
    GOOGLE_CLIENT_ID
  );
  googleUrl.searchParams.set(
    "redirect_uri",
    GOOGLE_CALLBACK
  );
  googleUrl.searchParams.set(
    "response_type",
    "code"
  );
  googleUrl.searchParams.set(
    "scope",
    "openid email profile"
  );
  googleUrl.searchParams.set(
    "state",
    state
  );
  const headers = new Headers();
  headers.set(
    "Location",
    googleUrl.toString()
  );
  if (new URL(request.url).searchParams.get("client") === "android") {
    headers.append("Set-Cookie", serializeCookie("oauth_app", "1", {
      maxAge: 600, domain: COOKIE_DOMAIN, path: "/", httpOnly: true, secure: true, sameSite: "Lax"
    }));
  }
  const linkTicket = new URL(request.url).searchParams.get("link_ticket");
  if (linkTicket) {
    if (!/^[A-Za-z0-9_-]{24,100}$/.test(linkTicket)) return new Response("Google 連結驗證碼無效。", { status: 400 });
    headers.append("Set-Cookie", serializeCookie("oauth_link", linkTicket, {
      maxAge: 600, domain: COOKIE_DOMAIN, path: "/", httpOnly: true, secure: true, sameSite: "Lax"
    }));
  }
  headers.append(
    "Set-Cookie",
    serializeCookie(
      "oauth_state",
      state,
      {
        maxAge: 600,
        domain: COOKIE_DOMAIN,
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "Lax"
      }
    )
  );
  return new Response(
    null,
    {
      status: 302,
      headers
    }
  );
}
__name(handleLogin, "handleLogin");
async function handleGoogleCallback(request, env) {
  if (!env.GOOGLE_CLIENT_SECRET) {
    return new Response(
      "Cloudflare Worker \u5C1A\u672A\u8A2D\u5B9A GOOGLE_CLIENT_SECRET\u3002",
      {
        status: 500
      }
    );
  }
  if (!env.SESSION_SECRET) {
    return new Response(
      "Cloudflare Worker \u5C1A\u672A\u8A2D\u5B9A SESSION_SECRET\u3002",
      {
        status: 500
      }
    );
  }
  const url = new URL(
    request.url
  );
  const code = url.searchParams.get(
    "code"
  );
  const state = url.searchParams.get(
    "state"
  );
  const error = url.searchParams.get(
    "error"
  );
  if (error) {
    return new Response(
      `Google \u767B\u5165\u5931\u6557\uFF1A${error}`,
      {
        status: 400
      }
    );
  }
  if (!code || !state) {
    return new Response(
      "Google OAuth \u56DE\u50B3\u8CC7\u6599\u4E0D\u5B8C\u6574\u3002",
      {
        status: 400
      }
    );
  }
  const cookies = parseCookies(
    request
  );
  const savedState = cookies.oauth_state;
  if (!savedState || savedState !== state) {
    return new Response(
      "OAuth State \u9A57\u8B49\u5931\u6557\uFF0C\u8ACB\u91CD\u65B0\u767B\u5165\u3002",
      {
        status: 400
      }
    );
  }
  const tokenResponse = await fetch(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        code,
        client_id: GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: GOOGLE_CALLBACK,
        grant_type: "authorization_code"
      })
    }
  );
  if (!tokenResponse.ok) {
    const errorText = await tokenResponse.text();
    console.error(
      "Google token exchange failed:",
      errorText
    );
    return new Response(
      `Google Token \u4EA4\u63DB\u5931\u6557\u3002${errorText}`,
      {
        status: 400
      }
    );
  }
  const tokenData = await tokenResponse.json();
  const accessToken = tokenData.access_token;
  if (!accessToken) {
    return new Response(
      "Google \u6C92\u6709\u56DE\u50B3 Access Token\u3002",
      {
        status: 400
      }
    );
  }
  const userResponse = await fetch(
    "https://www.googleapis.com/oauth2/v2/userinfo",
    {
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    }
  );
  if (!userResponse.ok) {
    console.error(
      "Google userinfo failed:",
      await userResponse.text()
    );
    return new Response(
      "\u7121\u6CD5\u53D6\u5F97 Google \u4F7F\u7528\u8005\u8CC7\u6599\u3002",
      {
        status: 400
      }
    );
  }
  const googleUser = await userResponse.json();
  const googleProfile = {
    sub: String(googleUser.id || ""),
    email: bolsNormalizeEmail(googleUser.email || ""),
    name: String(googleUser.name || googleUser.email || "Minecraft 玩家"),
    picture: String(googleUser.picture || "")
  };
  const verifiedEmail = googleUser.verified_email === true;
  if (!googleProfile.sub || !bolsValidEmail(googleProfile.email)) {
    return new Response("Google 使用者資料不完整。", { status: 400 });
  }
  const authCookies = parseCookies(request);
  let accountUser = null;
  if (authCookies.oauth_link) {
    const ticket = await bolsAuthStore(env, { action: "consumeTicket", ticket: authCookies.oauth_link });
    if (!ticket.ok || !ticket.userId) return new Response("Google 連結已失效，請回到 App 重新操作。", { status: 401 });
    const linked = await bolsAuthStore(env, {
      action: "linkGoogle",
      userId: ticket.userId,
      googleSub: googleProfile.sub,
      googleEmail: googleProfile.email,
      emailVerified: verifiedEmail,
      name: googleProfile.name,
      picture: googleProfile.picture
    });
    if (!linked.ok) return new Response(linked.error || "Google 帳號無法連結。", { status: linked.status || 409 });
    accountUser = linked.user;
  } else {
    const byGoogle = await bolsAuthStore(env, { action: "byGoogle", googleSub: googleProfile.sub });
    accountUser = byGoogle.user || null;
    if (!accountUser) {
      const byEmail = await bolsAuthStore(env, { action: "byEmail", email: googleProfile.email });
      if (byEmail.user) {
        return new Response("這個 Email 已有帳號。請先使用 Email 密碼登入，再從個人中心主動連結 Google。", { status: 409 });
      } else {
        const googleAccount = {
          id: googleProfile.sub,
          email: googleProfile.email,
          name: googleProfile.name,
          picture: googleProfile.picture,
          emailVerified: verifiedEmail,
          googleSub: googleProfile.sub,
          googleEmail: googleProfile.email,
          passwordSalt: "",
          passwordHash: "",
          passwordIterations: 0,
          createdAt: Date.now(),
          updatedAt: Date.now()
        };
        const created = await bolsAuthStore(env, { action: "createGoogle", user: googleAccount });
        if (!created.ok) return new Response(created.error || "無法建立 Google 帳號資料。", { status: created.status || 409 });
        accountUser = created.user;
      }
    }
  }
  const user = {
    sub: String(accountUser.id),
    email: accountUser.emailVerified ? accountUser.email : (verifiedEmail ? accountUser.googleEmail || googleProfile.email : ""),
    name: String(accountUser.name || googleProfile.name),
    picture: String(accountUser.picture || googleProfile.picture),
    authMethod: "google"
  };
  const session = await createSession(
    user,
    env.SESSION_SECRET
  );
  const oauthCookies = parseCookies(request);
  if (oauthCookies.oauth_app === "1") {
    const appCode = randomString(32);
    const roomId = env.CHAT_ROOM.idFromName("minecraft-app-auth");
    const room = env.CHAT_ROOM.get(roomId);
    const stored = await room.fetch("https://internal/internal/app-auth/code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: appCode, session, user, expiresAt: Date.now() + 120000 })
    });
    if (!stored.ok) return new Response("無法建立 App 登入交接，請重試。", { status: 500 });
    const appHeaders = new Headers();
    appHeaders.set("Location", `bolsminecraft://auth/callback?code=${encodeURIComponent(appCode)}`);
    appHeaders.append("Set-Cookie", serializeCookie("oauth_state", "", { maxAge: 0, domain: COOKIE_DOMAIN, path: "/", httpOnly: true, secure: true, sameSite: "Lax" }));
    appHeaders.append("Set-Cookie", serializeCookie("oauth_app", "", { maxAge: 0, domain: COOKIE_DOMAIN, path: "/", httpOnly: true, secure: true, sameSite: "Lax" }));
    appHeaders.append("Set-Cookie", serializeCookie("oauth_link", "", { maxAge: 0, domain: COOKIE_DOMAIN, path: "/", httpOnly: true, secure: true, sameSite: "Lax" }));
    return new Response(null, { status: 302, headers: appHeaders });
  }
  const headers = new Headers();
  headers.set(
    "Location",
    SITE_URL
  );
  headers.append(
    "Set-Cookie",
    serializeCookie(
      "session",
      session,
      {
        maxAge: 7 * 24 * 60 * 60,
        domain: COOKIE_DOMAIN,
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "Lax"
      }
    )
  );
  headers.append("Set-Cookie", serializeCookie("oauth_link", "", { maxAge: 0, domain: COOKIE_DOMAIN, path: "/", httpOnly: true, secure: true, sameSite: "Lax" }));
  headers.append(
    "Set-Cookie",
    serializeCookie(
      "oauth_state",
      "",
      {
        maxAge: 0,
        domain: COOKIE_DOMAIN,
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "Lax"
      }
    )
  );
  return new Response(
    null,
    {
      status: 302,
      headers
    }
  );
}
__name(handleGoogleCallback, "handleGoogleCallback");
async function handleMe(request, env) {
  if (!env.SESSION_SECRET) {
    return json(
      {
        ok: false,
        error: "Cloudflare Worker \u5C1A\u672A\u8A2D\u5B9A SESSION_SECRET\u3002"
      },
      500
    );
  }
  const user = await readSession(
    request,
    env.SESSION_SECRET
  );
  if (!user) {
    return json({
      ok: true,
      loggedIn: false,
      user: null
    });
  }
  return json({
    ok: true,
    loggedIn: true,
    user: {
      sub: user.sub,
      email: user.email,
      name: user.name,
      picture: user.picture
    }
  });
}
__name(handleMe, "handleMe");
async function handleLogout() {
  const headers = new Headers();
  headers.append(
    "Set-Cookie",
    serializeCookie(
      "session",
      "",
      {
        maxAge: 0,
        domain: COOKIE_DOMAIN,
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "Lax"
      }
    )
  );
  headers.append(
    "Set-Cookie",
    serializeCookie(
      "oauth_state",
      "",
      {
        maxAge: 0,
        domain: COOKIE_DOMAIN,
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "Lax"
      }
    )
  );
  headers.set(
    "Location",
    `${SITE_URL}/?logout=success`
  );
  return new Response(
    null,
    {
      status: 302,
      headers
    }
  );
}
__name(handleLogout, "handleLogout");
function isValidChannel(channel) {
  return Object.prototype.hasOwnProperty.call(
    CHANNELS,
    channel
  );
}
__name(isValidChannel, "isValidChannel");
function getChannelFromRequest(request) {
  const url = new URL(
    request.url
  );
  return url.searchParams.get(
    "channel"
  ) || "server";
}
__name(getChannelFromRequest, "getChannelFromRequest");
function getChatRoom(env, channel) {
  const id = env.CHAT_ROOM.idFromName(
    `minecraft-${channel}`
  );
  return env.CHAT_ROOM.get(
    id
  );
}
__name(getChatRoom, "getChatRoom");
function getVoiceRoom(env) {
  const id = env.CHAT_ROOM.idFromName(
    "minecraft-voice"
  );
  return env.CHAT_ROOM.get(
    id
  );
}
__name(getVoiceRoom, "getVoiceRoom");
async function handleChatGet(request, env) {
  const user = await readSession(
    request,
    env.SESSION_SECRET
  );
  if (!user) {
    return json(
      {
        error: "\u8ACB\u5148\u767B\u5165\u3002",
        code: "NOT_LOGGED_IN"
      },
      401
    );
  }
  const channel = getChannelFromRequest(
    request
  );
  if (!isValidChannel(
    channel
  )) {
    return json(
      {
        error: "\u4E0D\u5B58\u5728\u7684\u983B\u9053\u3002",
        code: "INVALID_CHANNEL"
      },
      400
    );
  }
  const room = getChatRoom(
    env,
    channel
  );
  const response = await room.fetch(
    new Request(
      `${AUTH_URL}/internal/history`,
      {
        method: "GET"
      }
    )
  );
  return withCors(
    response
  );
}
__name(handleChatGet, "handleChatGet");
async function handleChatPost(request, env) {
  const user = await readSession(
    request,
    env.SESSION_SECRET
  );
  if (!user) {
    return json(
      {
        error: "\u8ACB\u5148\u767B\u5165\u3002",
        code: "NOT_LOGGED_IN"
      },
      401
    );
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return json(
      {
        error: "JSON \u683C\u5F0F\u932F\u8AA4\u3002"
      },
      400
    );
  }
  // Read the channel from the JSON payload first; keep query-string fallback for older clients.
  const channel = String(
    body?.channel || getChannelFromRequest(request)
  );
  if (!isValidChannel(
    channel
  )) {
    return json(
      {
        error: "\u4E0D\u5B58\u5728\u7684\u983B\u9053\u3002",
        code: "INVALID_CHANNEL"
      },
      400
    );
  }
  const text = String(
    body?.text || ""
  ).trim();
  const attachment = body?.attachment && typeof body.attachment === "object" ? body.attachment : null;
  if (!text && !attachment) {
    return json(
      {
        error: "\u8A0A\u606F\u4E0D\u80FD\u70BA\u7A7A\u3002"
      },
      400
    );
  }
  if (text.length > MAX_MESSAGE_LENGTH) {
    return json(
      {
        error: `\u8A0A\u606F\u6700\u591A ${MAX_MESSAGE_LENGTH} \u5B57\u3002`
      },
      400
    );
  }
  const message = {
    id: crypto.randomUUID(),
    channel,
    text,
    createdAt: Date.now(),
    user: {
      sub: user.sub,
      name: user.name,
      email: user.email,
      picture: user.picture
    },
    ...attachment ? {
      attachment
    } : {}
  };
  const room = getChatRoom(
    env,
    channel
  );
  const response = await room.fetch(
    new Request(
      `${AUTH_URL}/internal/message`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(
          message
        )
      }
    )
  );
  return withCors(
    response
  );
}
__name(handleChatPost, "handleChatPost");
async function handleChatWebSocket(request, env) {
  const user = await readSession(
    request,
    env.SESSION_SECRET
  );
  if (!user) {
    return new Response(
      "Unauthorized",
      {
        status: 401
      }
    );
  }
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return new Response(
      "Expected WebSocket",
      {
        status: 426
      }
    );
  }
  const channel = getChannelFromRequest(
    request
  );
  if (!isValidChannel(
    channel
  )) {
    return new Response(
      "Invalid channel",
      {
        status: 400
      }
    );
  }
  const room = getChatRoom(
    env,
    channel
  );
  const url = new URL(
    request.url
  );
  url.pathname = "/internal/ws";
  url.searchParams.set(
    "channel",
    channel
  );
  const internalHeaders = new Headers();
  internalHeaders.set(
    "Upgrade",
    "websocket"
  );
  internalHeaders.set(
    "X-Chat-User",
    JSON.stringify({
      sub: user.sub || "",
      name: user.name || "Minecraft \u73A9\u5BB6",
      email: user.email || "",
      picture: user.picture || ""
    })
  );
  return room.fetch(
    new Request(
      url.toString(),
      {
        method: "GET",
        headers: internalHeaders
      }
    )
  );
}
__name(handleChatWebSocket, "handleChatWebSocket");
async function handleVoiceWebSocket(request, env) {
  const user = await readSession(
    request,
    env.SESSION_SECRET
  );
  if (!user) {
    return new Response(
      "Unauthorized",
      {
        status: 401
      }
    );
  }
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return new Response(
      "Expected WebSocket",
      {
        status: 426
      }
    );
  }
  const room = getVoiceRoom(
    env
  );
  const internalUrl = `${AUTH_URL}/internal/voice`;
  const headers = new Headers();
  headers.set(
    "Upgrade",
    "websocket"
  );
  headers.set(
    "X-Voice-User",
    JSON.stringify({
      sub: user.sub || "",
      name: user.name || "Minecraft \u73A9\u5BB6",
      email: user.email || "",
      picture: user.picture || ""
    })
  );
  return room.fetch(
    new Request(
      internalUrl,
      {
        method: "GET",
        headers
      }
    )
  );
}
__name(handleVoiceWebSocket, "handleVoiceWebSocket");
function sanitizeFileName(name) {
  const original = String(
    name || "file"
  );
  const normalized = original.normalize("NFKC").replace(
    /[<>:"/\\|?*\x00-\x1F]/g,
    "_"
  ).replace(
    /\s+/g,
    " "
  ).trim();
  const safe = normalized || "file";
  return safe.slice(
    -180
  );
}
__name(sanitizeFileName, "sanitizeFileName");
function getFileExtension(name) {
  const safe = sanitizeFileName(
    name
  );
  const index = safe.lastIndexOf(
    "."
  );
  if (index <= 0 || index === safe.length - 1) {
    return "";
  }
  return safe.slice(index + 1).toLowerCase().replace(
    /[^a-z0-9_-]/g,
    ""
  ).slice(
    0,
    20
  );
}
__name(getFileExtension, "getFileExtension");
async function uploadToSupabase(file, objectPath, env) {
  if (!env.SUPABASE_URL) {
    throw new Error(
      "SUPABASE_URL \u5C1A\u672A\u8A2D\u5B9A\u3002"
    );
  }
  if (!env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY \u5C1A\u672A\u8A2D\u5B9A\u3002"
    );
  }
  const uploadUrl = `${env.SUPABASE_URL}/storage/v1/object/${SUPABASE_BUCKET}/${objectPath}`;
  const response = await fetch(
    uploadUrl,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        "Content-Type": file.type || "application/octet-stream",
        "x-upsert": "false"
      },
      body: file
    }
  );
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Supabase Storage \u4E0A\u50B3\u5931\u6557\uFF1A${response.status} ${errorText}`
    );
  }
  return response;
}
__name(uploadToSupabase, "uploadToSupabase");
async function handleUpload(request, env) {
  const user = await readSession(
    request,
    env.SESSION_SECRET
  );
  if (!user) {
    return json(
      {
        error: "\u8ACB\u5148\u767B\u5165\u3002",
        code: "NOT_LOGGED_IN"
      },
      401
    );
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return json(
      {
        error: "Supabase Storage \u5C1A\u672A\u5B8C\u6210 Cloudflare \u8A2D\u5B9A\u3002",
        code: "SUPABASE_NOT_CONFIGURED"
      },
      500
    );
  }
  const channel = getChannelFromRequest(
    request
  );
  if (!isValidChannel(
    channel
  )) {
    return json(
      {
        error: "\u4E0D\u5B58\u5728\u7684\u983B\u9053\u3002"
      },
      400
    );
  }
  const contentLength = Number(
    request.headers.get(
      "Content-Length"
    ) || 0
  );
  if (contentLength && contentLength > MAX_UPLOAD_SIZE) {
    return json(
      {
        error: "\u6A94\u6848\u592A\u5927\uFF0C\u55AE\u6A94\u4E0A\u9650\u70BA 25 MB\u3002",
        code: "FILE_TOO_LARGE"
      },
      413
    );
  }
  let formData;
  try {
    formData = await request.formData();
  } catch {
    return json(
      {
        error: "\u7121\u6CD5\u8B80\u53D6\u6A94\u6848\u8CC7\u6599\uFF0C\u8ACB\u4F7F\u7528 multipart/form-data\u3002"
      },
      400
    );
  }
  const formFile = formData.get("file");
  if (!(formFile instanceof File)) {
    return json(
      {
        error: "\u627E\u4E0D\u5230\u6A94\u6848\uFF0C\u6B04\u4F4D\u540D\u7A31\u5FC5\u9808\u662F file\u3002"
      },
      400
    );
  }
  if (formFile.size <= 0) {
    return json(
      {
        error: "\u4E0D\u80FD\u4E0A\u50B3\u7A7A\u6A94\u6848\u3002"
      },
      400
    );
  }
  if (formFile.size > MAX_UPLOAD_SIZE) {
    return json(
      {
        error: "\u6A94\u6848\u592A\u5927\uFF0C\u55AE\u6A94\u4E0A\u9650\u70BA 25 MB\u3002",
        code: "FILE_TOO_LARGE"
      },
      413
    );
  }
  const originalName = sanitizeFileName(
    formFile.name
  );
  const extension = getFileExtension(
    originalName
  );
  const userPart = String(
    user.sub || "user"
  ).replace(
    /[^a-zA-Z0-9_-]/g,
    ""
  ).slice(
    0,
    80
  ) || "user";
  const date = (/* @__PURE__ */ new Date()).toISOString().slice(
    0,
    10
  );
  const unique = `${Date.now()}-${crypto.randomUUID()}`;
  const objectPath = `${channel}/${date}/${userPart}/${unique}${extension ? `.${extension}` : ""}`;
  try {
    await uploadToSupabase(
      formFile,
      objectPath,
      env
    );
    const publicUrl = `${env.SUPABASE_URL}/storage/v1/object/public/${SUPABASE_BUCKET}/${objectPath}`;
    const attachment = {
      name: originalName,
      size: formFile.size,
      type: formFile.type || "application/octet-stream",
      url: publicUrl,
      path: objectPath
    };
    const message = {
      id: crypto.randomUUID(),
      channel,
      text: "",
      createdAt: Date.now(),
      user: {
        sub: user.sub,
        name: user.name,
        email: user.email,
        picture: user.picture
      },
      attachment
    };
    const room = getChatRoom(
      env,
      channel
    );
    const messageResponse = await room.fetch(
      new Request(
        `${AUTH_URL}/internal/message`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify(
            message
          )
        }
      )
    );
    if (!messageResponse.ok) {
      return json({
        ok: true,
        uploaded: true,
        messageCreated: false,
        warning: "\u6A94\u6848\u5DF2\u4E0A\u50B3\uFF0C\u4F46\u804A\u5929\u8A0A\u606F\u5EFA\u7ACB\u5931\u6557\u3002",
        file: attachment
      });
    }
    return json({
      ok: true,
      uploaded: true,
      messageCreated: true,
      file: attachment,
      message
    });
  } catch (error) {
    console.error(
      "Supabase upload error:",
      error
    );
    return json(
      {
        error: error instanceof Error ? error.message : "\u6A94\u6848\u4E0A\u50B3\u5931\u6557\u3002",
        code: "UPLOAD_FAILED"
      },
      500
    );
  }
}
__name(handleUpload, "handleUpload");
async function handleStatus(request, env) {
  const user = await readSession(
    request,
    env.SESSION_SECRET
  );
  return json({
    ok: true,
    loggedIn: !!user,
    channels: CHANNELS,
    site: SITE_URL,
    auth: AUTH_URL,
    storage: !!env.SUPABASE_URL && !!env.SUPABASE_SERVICE_ROLE_KEY
  });
}
__name(handleStatus, "handleStatus");

// ---------------------------------------------------------------------------
// Push notifications: Web Push (RFC 8291 / RFC 8292) + optional Android FCM.
// Secrets are configured in Cloudflare Worker settings, never committed here.
// ---------------------------------------------------------------------------
function bytesToBase64Url(bytes) {
  return base64urlEncode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
}
function concatBytes(...arrays) {
  const length = arrays.reduce((sum, value) => sum + value.length, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  for (const value of arrays) { result.set(value, offset); offset += value.length; }
  return result;
}
async function hmacBytes(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, dataBytes));
}
async function hkdfExpand(prk, info, length) {
  const blocks = [];
  let previous = new Uint8Array(0);
  let outputLength = 0;
  for (let counter = 1; outputLength < length; counter++) {
    if (counter > 255) throw new Error("HKDF output too long");
    previous = await hmacBytes(prk, concatBytes(previous, info, new Uint8Array([counter])));
    blocks.push(previous);
    outputLength += previous.length;
  }
  return concatBytes(...blocks).slice(0, length);
}
async function hkdfExtract(salt, ikm) {
  return hmacBytes(salt, ikm);
}
function pemPrivateKeyBytes(pem) {
  const clean = String(pem || "").replace(/\\n/g, "\n").replace(/-----BEGIN PRIVATE KEY-----/g, "").replace(/-----END PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  const binary = atob(clean);
  const output = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) output[i] = binary.charCodeAt(i);
  return output;
}
function escapeRegex(text) { return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
function hasMention(text, aliases) {
  const content = String(text || "").toLocaleLowerCase();
  for (const aliasValue of aliases) {
    const alias = String(aliasValue || "").trim().replace(/^@+/, "").toLocaleLowerCase();
    if (!alias || alias.length > 120) continue;
    const needle = "@" + alias;
    let start = 0;
    while ((start = content.indexOf(needle, start)) !== -1) {
      const next = content[start + needle.length] || "";
      if (!next || /[\s.,!?;:，。！？；：()（）\[\]{}<>]/u.test(next)) return true;
      start += needle.length;
    }
  }
  return false;
}
function isAllowedPushEndpoint(url) {
  const host = String(url?.hostname || "").toLowerCase();
  if (url?.protocol !== "https:" || (url.port && url.port !== "443")) return false;
  return host === "fcm.googleapis.com" ||
    host === "updates.push.services.mozilla.com" || host === "push.services.mozilla.com" || host.endsWith(".push.services.mozilla.com") ||
    host === "web.push.apple.com" || host.endsWith(".push.apple.com") ||
    host.endsWith(".notify.windows.com");
}
function pushAliases(record) {
  const aliases = [record?.userName, record?.email];
  if (record?.email && String(record.email).includes("@")) aliases.push(String(record.email).split("@")[0]);
  return aliases.filter(Boolean);
}
function pushPreview(message) {
  const text = String(message?.text || "").trim();
  if (text) return text.length > 140 ? text.slice(0, 137) + "…" : text;
  if (message?.attachment?.name) return "📎 " + String(message.attachment.name).slice(0, 120);
  return "有新訊息";
}
function buildPushContent(message, mentioned) {
  const sender = String(message?.user?.name || message?.user?.email || "Minecraft 玩家").slice(0, 80);
  const body = `${sender}：${pushPreview(message)}`.slice(0, 220);
  const channel = String(message?.channel || "server");
  return {
    title: mentioned ? `💬 ${sender} 提及了你` : "📢 伺服器公告",
    body,
    url: `${SITE_URL}/`,
    channel,
    type: mentioned ? "mention" : "announcement"
  };
}
async function createVapidJwt(endpoint, env) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) throw new Error("VAPID keys not configured");
  const origin = new URL(endpoint).origin;
  const now = Math.floor(Date.now() / 1000);
  const header = bytesToBase64Url(utf8Encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = bytesToBase64Url(utf8Encode(JSON.stringify({ aud: origin, exp: now + 12 * 60 * 60, sub: env.VAPID_SUBJECT || `${SITE_URL}/` })));
  const input = `${header}.${payload}`;
  const privateBytes = base64urlDecode(String(env.VAPID_PRIVATE_KEY).trim());
  const key = await crypto.subtle.importKey("pkcs8", privateBytes, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8Encode(input)));
  return `${input}.${bytesToBase64Url(signature)}`;
}
async function encryptWebPush(subscription, payload) {
  const userPublicKey = base64urlDecode(String(subscription?.keys?.p256dh || ""));
  const authSecret = base64urlDecode(String(subscription?.keys?.auth || ""));
  if (userPublicKey.length !== 65 || !authSecret.length) throw new Error("Invalid Web Push subscription keys");
  const importedUserKey = await crypto.subtle.importKey("raw", userPublicKey, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ephemeralKeys = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const serverPublicKey = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeralKeys.publicKey));
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: importedUserKey }, ephemeralKeys.privateKey, 256));
  const keyInfo = concatBytes(utf8Encode("WebPush: info\0"), userPublicKey, serverPublicKey);
  const prkKey = await hkdfExtract(authSecret, sharedSecret);
  const ikm = await hkdfExpand(prkKey, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hkdfExtract(salt, ikm);
  const cek = await hkdfExpand(prk, utf8Encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfExpand(prk, utf8Encode("Content-Encoding: nonce\0"), 12);
  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const recordPlaintext = concatBytes(utf8Encode(JSON.stringify(payload)), new Uint8Array([2]));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, aesKey, recordPlaintext));
  const recordSize = new Uint8Array(4);
  new DataView(recordSize.buffer).setUint32(0, 4096, false);
  const keyLength = new Uint8Array([serverPublicKey.length]);
  return concatBytes(salt, recordSize, keyLength, serverPublicKey, ciphertext);
}
async function sendWebPush(subscriptionRecord, payload, env) {
  const endpoint = String(subscriptionRecord?.endpoint || "");
  const endpointUrl = new URL(endpoint);
  if (!isAllowedPushEndpoint(endpointUrl)) throw new Error("Push endpoint is not an allowed push-service origin");
  const encryptedBody = await encryptWebPush(subscriptionRecord.subscription, payload);
  const jwt = await createVapidJwt(endpoint, env);
  return fetch(endpoint, {
    method: "POST",
    headers: {
      "Authorization": `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`,
      "TTL": "86400",
      "Urgency": "high",
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream"
    },
    body: encryptedBody
  });
}

let cachedFcmToken = null;
async function getFcmAccessToken(env) {
  if (!env.FCM_PROJECT_ID || !env.FCM_CLIENT_EMAIL || !env.FCM_PRIVATE_KEY) return null;
  if (cachedFcmToken && cachedFcmToken.expiresAt > Date.now() + 60000) return cachedFcmToken.value;
  const now = Math.floor(Date.now() / 1000);
  const head = bytesToBase64Url(utf8Encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = bytesToBase64Url(utf8Encode(JSON.stringify({
    iss: env.FCM_CLIENT_EMAIL,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  })));
  const unsigned = `${head}.${claims}`;
  const key = await crypto.subtle.importKey("pkcs8", pemPrivateKeyBytes(env.FCM_PRIVATE_KEY), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, utf8Encode(unsigned)));
  const assertion = `${unsigned}.${bytesToBase64Url(signature)}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion })
  });
  if (!response.ok) throw new Error(`FCM OAuth failed: ${response.status} ${await response.text()}`);
  const tokenResponse = await response.json();
  cachedFcmToken = { value: tokenResponse.access_token, expiresAt: Date.now() + Number(tokenResponse.expires_in || 3600) * 1000 };
  return cachedFcmToken.value;
}
async function sendFcmPush(device, payload, env) {
  const accessToken = await getFcmAccessToken(env);
  if (!accessToken) return { skipped: true };
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(env.FCM_PROJECT_ID)}/messages:send`, {
    method: "POST",
    headers: { "Authorization": `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ message: {
      token: device.token,
      data: { title: payload.title, body: payload.body, url: payload.url, channel: payload.channel, type: payload.type },
      android: { priority: "HIGH", ttl: "86400s" }
    } })
  });
  const text = await response.text();
  if (!response.ok) console.warn("FCM send failed", response.status, text.slice(0, 300));
  return { ok: response.ok, status: response.status, responseText: text };
}
async function readAuthenticatedUser(request, env) {
  if (!env.SESSION_SECRET) return null;
  return readSession(request, env.SESSION_SECRET);
}
async function getPushRoom(env) {
  const id = env.CHAT_ROOM.idFromName("minecraft-push");
  return env.CHAT_ROOM.get(id);
}
async function handlePushPublicKey(request, env) {
  if (!env.VAPID_PUBLIC_KEY) return json({ ok: false, error: "網站推播尚未設定 VAPID 金鑰。" }, 503);
  return json({ ok: true, vapidPublicKey: env.VAPID_PUBLIC_KEY });
}
async function handlePushSubscribe(request, env) {
  const user = await readAuthenticatedUser(request, env);
  if (!user) return json({ ok: false, error: "請先登入。", code: "NOT_LOGGED_IN" }, 401);
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return json({ ok: false, error: "網站推播尚未設定 VAPID 金鑰。" }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "JSON 格式錯誤。" }, 400); }
  const subscription = body?.subscription;
  const endpoint = String(subscription?.endpoint || "");
  let endpointUrl;
  try { endpointUrl = new URL(endpoint); } catch { return json({ ok: false, error: "推播訂閱資料不完整。" }, 400); }
  if (!isAllowedPushEndpoint(endpointUrl) || !subscription?.keys?.p256dh || !subscription?.keys?.auth) return json({ ok: false, error: "推播訂閱資料無效或不受支援。" }, 400);
  const room = await getPushRoom(env);
  const response = await room.fetch(new Request("https://internal/internal/push/subscribe", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ownerSub: String(user.sub || ""), userName: String(user.name || user.email || "Minecraft 玩家"), email: String(user.email || ""), subscription })
  }));
  return withCors(response);
}
async function handlePushUnsubscribe(request, env) {
  const user = await readAuthenticatedUser(request, env);
  if (!user) return json({ ok: false, error: "請先登入。", code: "NOT_LOGGED_IN" }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "JSON 格式錯誤。" }, 400); }
  const endpoint = String(body?.endpoint || "");
  if (!endpoint) return json({ ok: false, error: "缺少推播端點。" }, 400);
  const room = await getPushRoom(env);
  const response = await room.fetch(new Request("https://internal/internal/push/unsubscribe", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ownerSub: String(user.sub || ""), endpoint })
  }));
  return withCors(response);
}
async function handleDeviceRegister(request, env) {
  const user = await readAuthenticatedUser(request, env);
  if (!user) return json({ ok: false, error: "請先登入。", code: "NOT_LOGGED_IN" }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "JSON 格式錯誤。" }, 400); }
  const token = String(body?.token || "").trim();
  if (token.length < 30 || token.length > 4096) return json({ ok: false, error: "Android 推播 Token 無效。" }, 400);
  if (!env.FCM_PROJECT_ID || !env.FCM_CLIENT_EMAIL || !env.FCM_PRIVATE_KEY) return json({ ok: false, error: "Android 推播尚未完成 Firebase/FCM 伺服器設定。" }, 503);
  const room = await getPushRoom(env);
  const response = await room.fetch(new Request("https://internal/internal/push/device/register", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ownerSub: String(user.sub || ""), userName: String(user.name || user.email || "Minecraft 玩家"), email: String(user.email || ""), token })
  }));
  return withCors(response);
}
async function handleDeviceUnregister(request, env) {
  const user = await readAuthenticatedUser(request, env);
  if (!user) return json({ ok: false, error: "請先登入。", code: "NOT_LOGGED_IN" }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "JSON 格式錯誤。" }, 400); }
  const token = String(body?.token || "").trim();
  if (!token) return json({ ok: false, error: "缺少 Android 推播 Token。" }, 400);
  const room = await getPushRoom(env);
  const response = await room.fetch(new Request("https://internal/internal/push/device/unregister", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ownerSub: String(user.sub || ""), token })
  }));
  return withCors(response);
}

var ChatRoom = class extends DurableObject {
  static {
    __name(this, "ChatRoom");
  }
  constructor(ctx, env) {
    super(
      ctx,
      env
    );
    this.ctx = ctx;
    this.env = env;
  }
  /* =======================================================
     Music state
  ======================================================= */
  async loadMusicState() {
    let state = await this.ctx.storage.get("musicState");
    if (!state || typeof state !== "object") {
      state = {
        queue: [],
        index: 0,
        status: "stopped",
        position: 0,
        updatedAt: Date.now()
      };
      await this.ctx.storage.put("musicState", state);
    }
    if (!Array.isArray(state.queue)) state.queue = [];
    if (!Number.isInteger(state.index)) state.index = 0;
    if (state.index < 0) state.index = 0;
    if (state.index >= state.queue.length) state.index = Math.max(0, state.queue.length - 1);
    if (!["playing", "paused", "stopped"].includes(state.status)) state.status = "stopped";
    if (!Number.isFinite(Number(state.position))) state.position = 0;
    if (!Number.isFinite(Number(state.updatedAt))) state.updatedAt = Date.now();
    return state;
  }
  async saveMusicState(state) {
    await this.ctx.storage.put("musicState", state);
  }
  async broadcastMusicState(state) {
    const text = JSON.stringify({ type: "music-state", state });
    for (const socket of this.ctx.getWebSockets()) {
      try {
        const attachment = socket.deserializeAttachment();
        if (attachment?.mode === "music") socket.send(text);
      } catch {
      }
    }
  }
  async applyMusicAction(body) {
    const state = await this.loadMusicState();
    const action = String(body.action || "");
    const now = Date.now();
    const currentPosition = /* @__PURE__ */ __name(() => {
      const base = Math.max(0, Number(state.position) || 0);
      if (state.status !== "playing") return base;
      return base + Math.max(0, now - Number(state.updatedAt || now)) / 1e3;
    }, "currentPosition");
    if (action === "add") {
      const track = body.track;
      if (!track || typeof track !== "object" || !track.id || !track.url || !track.name) {
        throw new Error("\u7121\u6548\u7684\u97F3\u6A02\u8CC7\u6599\u3002");
      }
      const safeTrack = {
        id: String(track.id).slice(0, 120),
        name: String(track.name).slice(0, 200),
        url: String(track.url).slice(0, 2e3),
        size: Number(track.size) || 0,
        type: String(track.type || "audio/mpeg").slice(0, 100),
        duration: Number.isFinite(Number(track.duration)) ? Number(track.duration) : null,
        addedBySub: String(track.addedBySub || body.user?.sub || "").slice(0, 200),
        addedByName: String(track.addedByName || body.user?.name || "\u73A9\u5BB6").slice(0, 120),
        createdAt: Number(track.createdAt) || now
      };
      if (state.queue.length >= MUSIC_MAX_QUEUE) {
        state.queue.shift();
        state.index = Math.max(0, state.index - 1);
      }
      state.queue.push(safeTrack);
      if (state.queue.length === 1) {
        state.index = 0;
        state.position = 0;
        state.status = "playing";
        state.updatedAt = now;
      }
    } else if (action === "play") {
      if (state.queue.length) {
        state.position = currentPosition();
        state.status = "playing";
        state.updatedAt = now;
      }
    } else if (action === "pause") {
      state.position = currentPosition();
      state.status = "paused";
      state.updatedAt = now;
    } else if (action === "seek") {
      const position = Number(body.position);
      if (Number.isFinite(position) && position >= 0) {
        state.position = Math.min(position, 24 * 60 * 60);
        state.updatedAt = now;
      }
    } else if (action === "next" || action === "ended") {
      if (state.queue.length) {
        state.position = 0;
        if (state.index < state.queue.length - 1) {
          state.index += 1;
          state.status = "playing";
        } else {
          state.status = "stopped";
        }
        state.updatedAt = now;
      }
    } else if (action === "prev") {
      if (state.queue.length) {
        state.position = 0;
        if (state.index > 0) state.index -= 1;
        state.status = "playing";
        state.updatedAt = now;
      }
    } else if (action === "clear") {
      state.queue = [];
      state.index = 0;
      state.position = 0;
      state.status = "stopped";
      state.updatedAt = now;
    }
    await this.saveMusicState(state);
    await this.broadcastMusicState(state);
    return state;
  }
  /* =======================================================
     Chat History
  ======================================================= */
  async loadMessages() {
    const messages = await this.ctx.storage.get(
      "messages"
    );
    if (!Array.isArray(
      messages
    )) {
      return [];
    }
    return messages;
  }
  async saveMessages(messages) {
    await this.ctx.storage.put(
      "messages",
      messages.slice(
        -MAX_HISTORY
      )
    );
  }
  async createMessage(message) {
    const messages = await this.loadMessages();
    messages.push(message);
    await this.saveMessages(messages);
    await this.broadcast(message);
    // Isolate push delivery failures so chat history and realtime messages keep working.
    try {
      const pushRoomId = this.env.CHAT_ROOM.idFromName("minecraft-push");
      const pushRoom = this.env.CHAT_ROOM.get(pushRoomId);
      await pushRoom.fetch(new Request("https://internal/internal/push/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message })
      }));
    } catch (error) {
      console.error("Push notification dispatch failed:", error);
    }
    return message;
  }
  async broadcast(message) {
    const sockets = this.ctx.getWebSockets();
    const text = JSON.stringify(
      message
    );
    for (const socket of sockets) {
      try {
        socket.send(
          text
        );
      } catch {
        try {
          socket.close();
        } catch {
        }
      }
    }
  }
  /* =======================================================
     Durable Object Fetch
  ======================================================= */
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/auth" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), { status: 400, headers: { "Content-Type": "application/json" } }); }
      const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
      const action = String(body.action || "");
      const email = String(body.email || "").trim().toLowerCase();
      if (action === "byEmail") {
        const id = await this.ctx.storage.get("authEmail:" + email);
        const user = id ? await this.ctx.storage.get("authUser:" + id) : null;
        return reply({ ok: true, user: user || null });
      }
      if (action === "byId") {
        const user = body.id ? await this.ctx.storage.get("authUser:" + String(body.id)) : null;
        return reply({ ok: true, user: user || null });
      }
      if (action === "byGoogle") {
        const id = body.googleSub ? await this.ctx.storage.get("authGoogle:" + String(body.googleSub)) : null;
        const user = id ? await this.ctx.storage.get("authUser:" + id) : null;
        return reply({ ok: true, user: user || null });
      }
      if (action === "createPassword" || action === "createGoogle") {
        const user = body.user;
        if (!user?.id || !user?.email || !user?.name) return reply({ ok: false, error: "帳號資料不完整。" }, 400);
        const normalized = String(user.email).trim().toLowerCase();
        if (await this.ctx.storage.get("authEmail:" + normalized)) return reply({ ok: false, error: "這個 Email 已有帳號，請直接登入或連結 Google。" }, 409);
        if (action === "createGoogle" && user.googleSub && await this.ctx.storage.get("authGoogle:" + String(user.googleSub))) return reply({ ok: false, error: "這個 Google 帳號已存在。" }, 409);
        await this.ctx.storage.put("authUser:" + String(user.id), user);
        await this.ctx.storage.put("authEmail:" + normalized, String(user.id));
        if (user.googleSub) await this.ctx.storage.put("authGoogle:" + String(user.googleSub), String(user.id));
        return reply({ ok: true, user });
      }
      if (action === "linkGoogle") {
        const userId = String(body.userId || "");
        const googleSub = String(body.googleSub || "");
        const googleEmail = String(body.googleEmail || "").trim().toLowerCase();
        if (!userId || !googleSub || !googleEmail) return reply({ ok: false, error: "Google 帳號資料不完整。" }, 400);
        const linkedId = await this.ctx.storage.get("authGoogle:" + googleSub);
        if (linkedId && linkedId !== userId) return reply({ ok: false, error: "這個 Google 帳號已連結到其他帳號。" }, 409);
        const user = await this.ctx.storage.get("authUser:" + userId);
        if (!user) return reply({ ok: false, error: "找不到要連結的帳號。" }, 404);
        if (user.googleSub && user.googleSub !== googleSub) return reply({ ok: false, error: "這個帳號已連結其他 Google 帳號。" }, 409);
        user.googleSub = googleSub;
        user.googleEmail = googleEmail;
        if (body.emailVerified === true && String(user.email).toLowerCase() === googleEmail) user.emailVerified = true;
        user.updatedAt = Date.now();
        await this.ctx.storage.put("authUser:" + userId, user);
        await this.ctx.storage.put("authGoogle:" + googleSub, userId);
        return reply({ ok: true, user });
      }
      if (action === "setPassword") {
        const userId = String(body.id || "");
        const user = userId ? await this.ctx.storage.get("authUser:" + userId) : null;
        if (!user) return reply({ ok: false, error: "找不到帳號。" }, 404);
        user.passwordSalt = String(body.salt || "");
        user.passwordHash = String(body.passwordHash || "");
        user.passwordIterations = Number(body.iterations || 210000);
        user.updatedAt = Date.now();
        await this.ctx.storage.put("authUser:" + userId, user);
        return reply({ ok: true, user });
      }
      if (action === "createTicket") {
        if (!body.ticket || !body.userId || !body.expiresAt) return reply({ ok: false }, 400);
        await this.ctx.storage.put("authTicket:" + String(body.ticket), { userId: String(body.userId), expiresAt: Number(body.expiresAt) });
        return reply({ ok: true });
      }
      if (action === "consumeTicket") {
        const key = "authTicket:" + String(body.ticket || "");
        const ticket = await this.ctx.storage.get(key);
        await this.ctx.storage.delete(key);
        if (!ticket || ticket.expiresAt < Date.now()) return reply({ ok: false, error: "Google 連結驗證碼已失效。" }, 401);
        return reply({ ok: true, userId: ticket.userId });
      }
      if (action === "attempt") {
        const key = "authAttempt:" + String(body.key || "");
        const now = Date.now();
        let record = await this.ctx.storage.get(key);
        if (body.mode === "clear") {
          await this.ctx.storage.delete(key);
          return reply({ ok: true, blocked: false });
        }
        if (body.mode === "fail") {
          if (!record || record.resetAt <= now) record = { count: 0, resetAt: now + 15 * 60 * 1000 };
          record.count += 1;
          await this.ctx.storage.put(key, record);
          return reply({ ok: true, blocked: record.count >= 8 });
        }
        if (!record || record.resetAt <= now) {
          if (record) await this.ctx.storage.delete(key);
          return reply({ ok: true, blocked: false });
        }
        return reply({ ok: true, blocked: record.count >= 8 });
      }
      return reply({ ok: false, error: "Unknown auth action" }, 400);
    }
    if (url.pathname === "/internal/app-auth/code" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return new Response(JSON.stringify({ ok: false }), { status: 400 }); }
      if (!body?.code || !body?.session || !body?.user || !body?.expiresAt) return new Response(JSON.stringify({ ok: false }), { status: 400 });
      await this.ctx.storage.put(`appAuth:${body.code}`, { session: body.session, user: body.user, expiresAt: body.expiresAt });
      return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
    }
    if (url.pathname === "/internal/app-auth/exchange" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), { status: 400, headers: { "Content-Type": "application/json" } }); }
      if (!body?.code || typeof body.code !== "string" || body.code.length > 100) return new Response(JSON.stringify({ ok: false, error: "Invalid code" }), { status: 400, headers: { "Content-Type": "application/json" } });
      const key = `appAuth:${body.code}`;
      const record = await this.ctx.storage.get(key);
      if (!record || record.expiresAt < Date.now()) {
        await this.ctx.storage.delete(key);
        return new Response(JSON.stringify({ ok: false, error: "登入碼無效或已過期，請重新登入。" }), { status: 401, headers: { "Content-Type": "application/json" } });
      }
      await this.ctx.storage.delete(key);
      return new Response(JSON.stringify({ ok: true, session: record.session, user: record.user }), { headers: { "Content-Type": "application/json" } });
    }
    if (url.pathname === "/internal/push/subscribe" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), { status: 400, headers: { "Content-Type": "application/json" } }); }
      if (!body?.ownerSub || !body?.subscription?.endpoint || !body?.subscription?.keys?.p256dh || !body?.subscription?.keys?.auth) return new Response(JSON.stringify({ ok: false, error: "Invalid subscription" }), { status: 400, headers: { "Content-Type": "application/json" } });
      const subscriptions = await this.ctx.storage.get("webPushSubscriptions") || [];
      const next = subscriptions.filter(item => item.endpoint !== body.subscription.endpoint);
      next.push({ ownerSub: String(body.ownerSub), userName: String(body.userName || "Minecraft 玩家"), email: String(body.email || ""), endpoint: String(body.subscription.endpoint), subscription: body.subscription, updatedAt: Date.now() });
      await this.ctx.storage.put("webPushSubscriptions", next);
      return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
    }
    if (url.pathname === "/internal/push/unsubscribe" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), { status: 400, headers: { "Content-Type": "application/json" } }); }
      const subscriptions = await this.ctx.storage.get("webPushSubscriptions") || [];
      await this.ctx.storage.put("webPushSubscriptions", subscriptions.filter(item => !(item.ownerSub === body?.ownerSub && item.endpoint === body?.endpoint)));
      return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
    }
    if (url.pathname === "/internal/push/device/register" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), { status: 400, headers: { "Content-Type": "application/json" } }); }
      if (!body?.ownerSub || !body?.token) return new Response(JSON.stringify({ ok: false, error: "Invalid device token" }), { status: 400, headers: { "Content-Type": "application/json" } });
      const devices = await this.ctx.storage.get("androidPushDevices") || [];
      const next = devices.filter(item => item.token !== body.token);
      next.push({ ownerSub: String(body.ownerSub), userName: String(body.userName || "Minecraft 玩家"), email: String(body.email || ""), token: String(body.token), updatedAt: Date.now() });
      await this.ctx.storage.put("androidPushDevices", next);
      return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
    }
    if (url.pathname === "/internal/push/device/unregister" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), { status: 400, headers: { "Content-Type": "application/json" } }); }
      const devices = await this.ctx.storage.get("androidPushDevices") || [];
      await this.ctx.storage.put("androidPushDevices", devices.filter(item => !(item.ownerSub === body?.ownerSub && item.token === body?.token)));
      return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
    }
    if (url.pathname === "/internal/push/notify" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), { status: 400, headers: { "Content-Type": "application/json" } }); }
      const message = body?.message;
      if (!message || typeof message !== "object") return new Response(JSON.stringify({ ok: true, sent: 0 }), { headers: { "Content-Type": "application/json" } });
      const channel = String(message.channel || "server");
      const text = String(message.text || "");
      const senderSub = String(message.user?.sub || "");
      const allAnnouncement = channel === "announcement";
      const webSubscriptions = await this.ctx.storage.get("webPushSubscriptions") || [];
      const androidDevices = await this.ctx.storage.get("androidPushDevices") || [];
      let sent = 0;
      const invalidEndpoints = new Set();
      const invalidTokens = new Set();
      const targets = [];
      for (const record of webSubscriptions) {
        if (!record.ownerSub || record.ownerSub === senderSub) continue;
        const mentioned = hasMention(text, pushAliases(record));
        if (allAnnouncement || mentioned) targets.push({ kind: "web", record, payload: buildPushContent(message, mentioned) });
      }
      for (const record of androidDevices) {
        if (!record.ownerSub || record.ownerSub === senderSub) continue;
        const mentioned = hasMention(text, pushAliases(record));
        if (allAnnouncement || mentioned) targets.push({ kind: "android", record, payload: buildPushContent(message, mentioned) });
      }
      for (const target of targets) {
        try {
          if (target.kind === "web") {
            if (!this.env.VAPID_PUBLIC_KEY || !this.env.VAPID_PRIVATE_KEY) continue;
            const response = await sendWebPush(target.record, target.payload, this.env);
            if (response.status === 404 || response.status === 410) invalidEndpoints.add(target.record.endpoint);
            else if (response.ok) sent++;
            else console.warn("Web Push endpoint returned", response.status, (await response.text()).slice(0, 200));
          } else {
            if (!this.env.FCM_PROJECT_ID || !this.env.FCM_CLIENT_EMAIL || !this.env.FCM_PRIVATE_KEY) continue;
            const result = await sendFcmPush(target.record, target.payload, this.env);
            if (result.status === 404 || result.responseText?.includes("UNREGISTERED")) invalidTokens.add(target.record.token);
            else if (result.ok) sent++;
          }
        } catch (error) {
          console.warn("Push delivery failed:", error?.message || error);
        }
      }
      if (invalidEndpoints.size) await this.ctx.storage.put("webPushSubscriptions", webSubscriptions.filter(item => !invalidEndpoints.has(item.endpoint)));
      if (invalidTokens.size) await this.ctx.storage.put("androidPushDevices", androidDevices.filter(item => !invalidTokens.has(item.token)));
      return new Response(JSON.stringify({ ok: true, matched: targets.length, sent }), { headers: { "Content-Type": "application/json" } });
    }
    if (request.method === "GET" && url.pathname === "/internal/history") {
      const messages = await this.loadMessages();
      return new Response(
        JSON.stringify({
          messages
        }),
        {
          headers: {
            "Content-Type": "application/json; charset=UTF-8"
          }
        }
      );
    }
    if (request.method === "POST" && url.pathname === "/internal/message") {
      let message;
      try {
        message = await request.json();
      } catch {
        return new Response(
          JSON.stringify({
            error: "Invalid JSON"
          }),
          {
            status: 400,
            headers: {
              "Content-Type": "application/json; charset=UTF-8"
            }
          }
        );
      }
      if (!message || typeof message !== "object") {
        return new Response(
          JSON.stringify({
            error: "Invalid message"
          }),
          {
            status: 400,
            headers: {
              "Content-Type": "application/json; charset=UTF-8"
            }
          }
        );
      }
      await this.createMessage(
        message
      );
      return new Response(
        JSON.stringify({
          ok: true,
          message
        }),
        {
          headers: {
            "Content-Type": "application/json; charset=UTF-8"
          }
        }
      );
    }
    if (request.method === "GET" && url.pathname === "/internal/music/state") {
      const state = await this.loadMusicState();
      return new Response(JSON.stringify({ state }), {
        headers: { "Content-Type": "application/json; charset=UTF-8" }
      });
    }
    if (request.method === "POST" && url.pathname === "/internal/music/action") {
      let body;
      try {
        body = await request.json();
      } catch {
        return new Response(JSON.stringify({ error: "Invalid JSON" }), {
          status: 400,
          headers: { "Content-Type": "application/json; charset=UTF-8" }
        });
      }
      try {
        const state = await this.applyMusicAction(body || {});
        return new Response(JSON.stringify({ ok: true, state }), {
          headers: { "Content-Type": "application/json; charset=UTF-8" }
        });
      } catch (error) {
        return new Response(JSON.stringify({ error: error?.message || "\u97F3\u6A02\u64CD\u4F5C\u5931\u6557\u3002" }), {
          status: 400,
          headers: { "Content-Type": "application/json; charset=UTF-8" }
        });
      }
    }
    if (request.method === "GET" && url.pathname === "/internal/music") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("Expected WebSocket", { status: 426 });
      }
      const userHeader = request.headers.get("X-Music-User");
      let user;
      try {
        user = JSON.parse(userHeader || "{}");
      } catch {
        return new Response("Invalid user", { status: 400 });
      }
      if (!user?.sub) return new Response("Unauthorized", { status: 401 });
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ mode: "music", user });
      const state = await this.loadMusicState();
      server.send(JSON.stringify({ type: "music-state", state }));
      return new Response(null, { status: 101, webSocket: client });
    }
    if (request.method === "GET" && url.pathname === "/internal/voice") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response(
          "Expected WebSocket",
          {
            status: 426
          }
        );
      }
      const userHeader = request.headers.get(
        "X-Voice-User"
      );
      if (!userHeader) {
        return new Response(
          "Unauthorized",
          {
            status: 401
          }
        );
      }
      let user;
      try {
        user = JSON.parse(
          userHeader
        );
      } catch {
        return new Response(
          "Invalid user",
          {
            status: 400
          }
        );
      }
      if (!user || !user.sub) {
        return new Response(
          "Unauthorized",
          {
            status: 401
          }
        );
      }
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(
        server
      );
      const peerId = crypto.randomUUID();
      server.serializeAttachment({
        mode: "voice",
        peerId,
        user
      });
      const participants = [];
      for (const socket of this.ctx.getWebSockets()) {
        try {
          const attachment = socket.deserializeAttachment();
          if (attachment?.mode === "voice" && attachment.peerId !== peerId) {
            participants.push({
              peerId: attachment.peerId,
              user: attachment.user
            });
          }
        } catch {
        }
      }
      server.send(
        JSON.stringify({
          type: "voice-state",
          selfPeerId: peerId,
          participants
        })
      );
      const joinMessage = JSON.stringify({
        type: "voice-join",
        peerId,
        user
      });
      for (const socket of this.ctx.getWebSockets()) {
        if (socket === server) {
          continue;
        }
        try {
          const attachment = socket.deserializeAttachment();
          if (attachment?.mode === "voice") {
            socket.send(
              joinMessage
            );
          }
        } catch {
        }
      }
      return new Response(
        null,
        {
          status: 101,
          webSocket: client
        }
      );
    }
    if (request.method === "GET" && url.pathname === "/internal/ws") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response(
          "Expected WebSocket",
          {
            status: 426
          }
        );
      }
      const channel = url.searchParams.get(
        "channel"
      ) || "server";
      if (!isValidChannel(
        channel
      )) {
        return new Response(
          "Invalid channel",
          {
            status: 400
          }
        );
      }
      const userHeader = request.headers.get(
        "X-Chat-User"
      );
      let authenticatedUser;
      try {
        authenticatedUser = JSON.parse(
          userHeader || "{}"
        );
      } catch {
        return new Response(
          "Invalid user",
          {
            status: 400
          }
        );
      }
      if (!authenticatedUser.sub) {
        return new Response(
          "Unauthorized",
          {
            status: 401
          }
        );
      }
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(
        server
      );
      server.serializeAttachment({
        mode: "chat",
        channel,
        user: authenticatedUser
      });
      return new Response(
        null,
        {
          status: 101,
          webSocket: client
        }
      );
    }
    return new Response(
      "Not found",
      {
        status: 404
      }
    );
  }
  /* =======================================================
     WebSocket Message
  ======================================================= */
  async webSocketMessage(ws, message) {
    try {
      const attachment = ws.deserializeAttachment() || {};
      let data;
      if (typeof message === "string") {
        data = JSON.parse(
          message
        );
      } else if (message instanceof ArrayBuffer) {
        data = JSON.parse(
          new TextDecoder().decode(
            message
          )
        );
      } else {
        data = JSON.parse(
          String(
            message
          )
        );
      }
      if (attachment.mode === "voice") {
        const allowedTypes = [
          "voice-offer",
          "voice-answer",
          "voice-ice"
        ];
        if (!data || !allowedTypes.includes(
          data.type
        )) {
          return;
        }
        const targetPeerId = String(
          data.toPeerId || data.targetPeerId || ""
        );
        if (!targetPeerId) {
          return;
        }
        const outgoing = {
          type: data.type,
          fromPeerId: attachment.peerId,
          fromUser: attachment.user,
          toPeerId: targetPeerId,
          payload: null
        };
        if (data.type === "voice-offer") {
          const sdp = data.sdp || data.offer || data.payload;
          if (!sdp) {
            return;
          }
          outgoing.sdp = sdp;
          outgoing.offer = sdp;
          outgoing.payload = sdp;
        } else if (data.type === "voice-answer") {
          const sdp = data.sdp || data.answer || data.payload;
          if (!sdp) {
            return;
          }
          outgoing.sdp = sdp;
          outgoing.answer = sdp;
          outgoing.payload = sdp;
        } else if (data.type === "voice-ice") {
          const candidate = data.candidate || data.ice || data.payload;
          if (!candidate) {
            return;
          }
          outgoing.candidate = candidate;
          outgoing.ice = candidate;
          outgoing.payload = candidate;
        }
        for (const socket of this.ctx.getWebSockets()) {
          try {
            const target = socket.deserializeAttachment();
            if (target?.mode === "voice" && target.peerId === targetPeerId) {
              socket.send(
                JSON.stringify(
                  outgoing
                )
              );
              break;
            }
          } catch {
          }
        }
        return;
      }
      if (attachment.mode !== "chat") {
        return;
      }
      const channel = attachment.channel || "server";
      const authenticatedUser = attachment.user;
      if (!authenticatedUser || !authenticatedUser.sub) {
        return;
      }
      if (!isValidChannel(
        channel
      )) {
        return;
      }
      if (!data || data.type !== "message") {
        return;
      }
      const text = String(
        data.text || ""
      ).trim();
      if (!text || text.length > MAX_MESSAGE_LENGTH) {
        return;
      }
      const newMessage = {
        id: crypto.randomUUID(),
        channel,
        text,
        createdAt: Date.now(),
        user: authenticatedUser
      };
      await this.createMessage(
        newMessage
      );
    } catch (error) {
      console.error(
        "WebSocket message error:",
        error
      );
    }
  }
  /* =======================================================
     WebSocket Close
  ======================================================= */
  async webSocketClose(ws) {
    try {
      const attachment = ws.deserializeAttachment() || {};
      if (attachment.mode === "voice") {
        const leaveMessage = JSON.stringify({
          type: "voice-leave",
          peerId: attachment.peerId
        });
        for (const socket of this.ctx.getWebSockets()) {
          if (socket === ws) {
            continue;
          }
          try {
            const target = socket.deserializeAttachment();
            if (target?.mode === "voice") {
              socket.send(
                leaveMessage
              );
            }
          } catch {
          }
        }
      }
    } catch (error) {
      console.error(
        "WebSocket close error:",
        error
      );
    }
    try {
      ws.close();
    } catch {
    }
  }
  /* =======================================================
     WebSocket Error
  ======================================================= */
  async webSocketError(ws, error) {
    console.error(
      "WebSocket error:",
      error
    );
  }
};
var MUSIC_MAX_QUEUE = 100;
var MUSIC_ALLOWED_EXTENSIONS = /* @__PURE__ */ new Set(["mp3", "ogg", "wav", "m4a", "aac"]);
function getMusicRoom(env) {
  return env.CHAT_ROOM.idFromName("minecraft-music");
}
__name(getMusicRoom, "getMusicRoom");
async function handleMusicGet(request, env) {
  const user = await readSession(request, env.SESSION_SECRET);
  if (!user) return json({ error: "\u8ACB\u5148\u767B\u5165\u3002", code: "NOT_LOGGED_IN" }, 401);
  const id = getMusicRoom(env);
  const room = env.CHAT_ROOM.get(id);
  const response = await room.fetch(new Request("https://internal/music/state", { method: "GET" }));
  return withCors(response);
}
__name(handleMusicGet, "handleMusicGet");
async function handleMusicPost(request, env) {
  const user = await readSession(request, env.SESSION_SECRET);
  if (!user) return json({ error: "\u8ACB\u5148\u767B\u5165\u3002", code: "NOT_LOGGED_IN" }, 401);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  if (!body || typeof body !== "object") return json({ error: "Invalid request" }, 400);
  const action = String(body.action || "").trim();
  const allowed = /* @__PURE__ */ new Set(["play", "pause", "next", "prev", "seek", "ended", "add", "clear"]);
  if (!allowed.has(action)) return json({ error: "\u672A\u77E5\u7684\u97F3\u6A02\u64CD\u4F5C\u3002" }, 400);
  if (action === "seek") {
    const position = Number(body.position);
    if (!Number.isFinite(position) || position < 0 || position > 24 * 60 * 60) {
      return json({ error: "\u7121\u6548\u7684\u64AD\u653E\u4F4D\u7F6E\u3002" }, 400);
    }
  }
  const payload = {
    action,
    position: action === "seek" ? Number(body.position) : void 0,
    track: action === "add" ? body.track : void 0,
    user: {
      sub: String(user.sub || ""),
      name: String(user.name || user.email || "\u73A9\u5BB6")
    }
  };
  const id = getMusicRoom(env);
  const room = env.CHAT_ROOM.get(id);
  const response = await room.fetch(new Request("https://internal/music/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  }));
  return withCors(response);
}
__name(handleMusicPost, "handleMusicPost");
async function handleMusicWebSocket(request, env) {
  const user = await readSession(request, env.SESSION_SECRET);
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Expected WebSocket", { status: 426 });
  }
  const id = getMusicRoom(env);
  const room = env.CHAT_ROOM.get(id);
  const internal = new Request("https://internal/music", {
    method: "GET",
    headers: {
      Upgrade: "websocket",
      "X-Music-User": JSON.stringify({
        sub: String(user.sub || ""),
        name: String(user.name || user.email || "\u73A9\u5BB6")
      })
    }
  });
  const response = await room.fetch(internal);
  return withCors(response);
}
__name(handleMusicWebSocket, "handleMusicWebSocket");
async function handleMusicUpload(request, env) {
  const user = await readSession(request, env.SESSION_SECRET);
  if (!user) return json({ error: "\u8ACB\u5148\u767B\u5165\u3002", code: "NOT_LOGGED_IN" }, 401);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return json({ error: "Supabase Storage \u5C1A\u672A\u5B8C\u6210 Cloudflare \u8A2D\u5B9A\u3002", code: "SUPABASE_NOT_CONFIGURED" }, 500);
  }
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength && contentLength > MAX_UPLOAD_SIZE) {
    return json({ error: "\u6A94\u6848\u592A\u5927\uFF0C\u55AE\u6A94\u4E0A\u9650\u70BA 25 MB\u3002", code: "FILE_TOO_LARGE" }, 413);
  }
  let formData;
  try {
    formData = await request.formData();
  } catch {
    return json({ error: "\u7121\u6CD5\u8B80\u53D6\u6A94\u6848\u8CC7\u6599\uFF0C\u8ACB\u4F7F\u7528 multipart/form-data\u3002" }, 400);
  }
  const formFile = formData.get("file");
  if (!(formFile instanceof File)) return json({ error: "\u627E\u4E0D\u5230\u97F3\u6A02\u6A94\uFF0C\u6B04\u4F4D\u540D\u7A31\u5FC5\u9808\u662F file\u3002" }, 400);
  if (formFile.size <= 0) return json({ error: "\u4E0D\u80FD\u4E0A\u50B3\u7A7A\u6A94\u6848\u3002" }, 400);
  if (formFile.size > MAX_UPLOAD_SIZE) return json({ error: "\u6A94\u6848\u592A\u5927\uFF0C\u55AE\u6A94\u4E0A\u9650\u70BA 25 MB\u3002", code: "FILE_TOO_LARGE" }, 413);
  const originalName = sanitizeFileName(formFile.name);
  const extension = getFileExtension(originalName);
  const mime = String(formFile.type || "").toLowerCase();
  if (!MUSIC_ALLOWED_EXTENSIONS.has(extension) || mime && !mime.startsWith("audio/")) {
    return json({ error: "\u76EE\u524D\u53EA\u63A5\u53D7 MP3\u3001OGG\u3001WAV\u3001M4A\u3001AAC\u3002" }, 400);
  }
  const userPart = String(user.sub || "user").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) || "user";
  const date = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const unique = `${Date.now()}-${crypto.randomUUID()}`;
  const objectPath = `music/${date}/${userPart}/${unique}.${extension}`;
  try {
    await uploadToSupabase(formFile, objectPath, env);
  } catch (error) {
    console.error("Music Supabase upload failed:", error);
    return json({ error: error.message || "\u97F3\u6A02\u4E0A\u50B3\u5931\u6557\u3002" }, 500);
  }
  const publicUrl = `${env.SUPABASE_URL}/storage/v1/object/public/${SUPABASE_BUCKET}/${objectPath}`;
  const track = {
    id: crypto.randomUUID(),
    name: originalName,
    url: publicUrl,
    size: formFile.size,
    type: mime || "application/octet-stream",
    addedBySub: String(user.sub || ""),
    addedByName: String(user.name || user.email || "\u73A9\u5BB6"),
    createdAt: Date.now()
  };
  const id = getMusicRoom(env);
  const room = env.CHAT_ROOM.get(id);
  const response = await room.fetch(new Request("https://internal/music/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "add",
      track,
      user: {
        sub: String(user.sub || ""),
        name: String(user.name || user.email || "\u73A9\u5BB6")
      }
    })
  }));
  if (!response.ok) {
    return withCors(response);
  }
  return json({ ok: true, track }, 200);
}
__name(handleMusicUpload, "handleMusicUpload");
var worker_default = {
  async fetch(request, env) {
    const url = new URL(
      request.url
    );
    const origin = request.headers.get(
      "Origin"
    ) || SITE_URL;
    if (request.method === "OPTIONS") {
      return new Response(
        null,
        {
          status: 204,
          headers: corsHeaders(
            origin
          )
        }
      );
    }
    if (url.pathname === "/login" || url.pathname === "/auth/google") {
      return handleLogin(
        request,
        env
      );
    }
    if (url.pathname === "/auth/callback") {
      return handleGoogleCallback(
        request,
        env
      );
    }
    if (url.pathname === "/me") {
      return handleMe(
        request,
        env
      );
    }
    if (url.pathname === "/logout") {
      return handleLogout();
    }
    if (url.pathname === "/api/auth/register" && request.method === "POST") return handlePasswordRegister(request, env, origin);
    if (url.pathname === "/api/auth/login" && request.method === "POST") return handlePasswordLogin(request, env, origin);
    if (url.pathname === "/api/auth/account" && request.method === "GET") return handleAuthAccount(request, env, origin);
    if (url.pathname === "/api/auth/password/change" && request.method === "POST") return handlePasswordChange(request, env, origin);
    if (url.pathname === "/api/auth/google/link/start" && request.method === "POST") return handleGoogleLinkStart(request, env, origin);
    if (url.pathname === "/api/auth/google/link/start-web" && request.method === "POST") return handleGoogleLinkStartWeb(request, env, origin);
    if (url.pathname === "/api/app-auth/exchange" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ ok: false, error: "Invalid JSON" }, 400, origin); }
      const roomId = env.CHAT_ROOM.idFromName("minecraft-app-auth");
      const room = env.CHAT_ROOM.get(roomId);
      const response = await room.fetch("https://internal/internal/app-auth/exchange", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
      });
      const data = await response.json();
      return json(data, response.status, origin);
    }
    if (url.pathname === "/api/push/vapid-public-key" && request.method === "GET") {
      return handlePushPublicKey(request, env);
    }
    if (url.pathname === "/api/push/subscribe" && request.method === "POST") {
      return handlePushSubscribe(request, env);
    }
    if (url.pathname === "/api/push/unsubscribe" && request.method === "POST") {
      return handlePushUnsubscribe(request, env);
    }
    if (url.pathname === "/api/push/device/register" && request.method === "POST") {
      return handleDeviceRegister(request, env);
    }
    if (url.pathname === "/api/push/device/unregister" && request.method === "POST") {
      return handleDeviceUnregister(request, env);
    }
    if (url.pathname === "/api/status") {
      return handleStatus(
        request,
        env
      );
    }
    if (url.pathname === "/api/music/ws") {
      return handleMusicWebSocket(request, env);
    }
    if (url.pathname === "/api/music" && request.method === "GET") {
      return handleMusicGet(request, env);
    }
    if (url.pathname === "/api/music" && request.method === "POST") {
      return handleMusicPost(request, env);
    }
    if (url.pathname === "/api/music/upload" && request.method === "POST") {
      return handleMusicUpload(request, env);
    }
    if (url.pathname === "/api/voice/ws") {
      return handleVoiceWebSocket(
        request,
        env
      );
    }
    if (url.pathname === "/api/chat/ws" || url.pathname === "/chat/ws") {
      return handleChatWebSocket(
        request,
        env
      );
    }
    if (url.pathname === "/api/chat" && request.method === "GET") {
      return handleChatGet(
        request,
        env
      );
    }
    if (url.pathname === "/api/chat" && request.method === "POST") {
      return handleChatPost(
        request,
        env
      );
    }
    if (url.pathname === "/api/upload" && request.method === "POST") {
      return handleUpload(
        request,
        env
      );
    }
    return json({
      ok: true,
      service: "Minecraft \u7121\u57A0\u4F3A\u670D\u5668 Auth API"
    });
  }
};
export {
  ChatRoom,
  worker_default as default
};
//# sourceMappingURL=worker.js.map