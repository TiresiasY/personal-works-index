const githubApi = "https://api.github.com";
const githubTokenUrl = "https://github.com/login/oauth/access_token";

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const headers = { Vary: "Origin" };
  if (origin === env.EDITOR_ORIGIN) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    headers["Access-Control-Allow-Methods"] = "GET, PUT, POST, OPTIONS";
    headers["Access-Control-Max-Age"] = "600";
  }
  return headers;
}

function allowedOrigin(request, env) {
  return request.headers.get("Origin") === env.EDITOR_ORIGIN;
}

function cookie(request, name) {
  const value = request.headers.get("Cookie") || "";
  const entry = value.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : "";
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function unbase64url(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

async function hmac(value, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))));
}

async function makeStateCookie(state, verifier, env) {
  const payload = base64url(new TextEncoder().encode(JSON.stringify({ state, verifier, created: Date.now() })));
  return `${payload}.${await hmac(payload, env.SESSION_SECRET)}`;
}

async function readStateCookie(value, env) {
  const [payload, signature] = value.split(".");
  if (!payload || !signature || (await hmac(payload, env.SESSION_SECRET)) !== signature) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(unbase64url(payload)));
    if (Date.now() - parsed.created > 10 * 60 * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

function randomToken(size = 32) {
  return base64url(crypto.getRandomValues(new Uint8Array(size)));
}

async function githubTokenRequest(body, env) {
  const response = await fetch(githubTokenUrl, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: env.GITHUB_APP_CLIENT_ID, client_secret: env.GITHUB_APP_CLIENT_SECRET, ...body }),
  });
  const result = await response.json();
  if (!response.ok || result.error) throw new Error(result.error_description || result.message || "GitHub authorization failed");
  return result;
}

async function githubRequest(path, token, options = {}) {
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};
  return fetch(`${githubApi}${path}`, {
    ...options,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "personal-works-index-editor",
      ...authHeaders,
      ...(options.headers || {}),
    },
  });
}

async function requireEditor(token, env) {
  if (!token) return null;
  const response = await githubRequest("/user", token);
  if (!response.ok) return null;
  const user = await response.json();
  return user.login === env.ALLOWED_LOGIN ? user : null;
}

function encodeFile(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function readLibrary(env) {
  const rawUrl = `https://raw.githubusercontent.com/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/main/library.json?rev=${Date.now()}`;
  const response = await fetch(rawUrl, { headers: { "Cache-Control": "no-cache" } });
  if (!response.ok) throw new Error(`Could not read library.json (${response.status})`);
  // Use the exact bytes shown to the editor for Git's optimistic concurrency check.
  const bytes = new Uint8Array(await response.arrayBuffer());
  const header = new TextEncoder().encode("blob " + bytes.length + "\0");
  const blob = new Uint8Array(header.length + bytes.length);
  blob.set(header);
  blob.set(bytes, header.length);
  const digest = await crypto.subtle.digest("SHA-1", blob);
  const sha = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  return { data: JSON.parse(new TextDecoder().decode(bytes)), sha };
}

async function handle(request, env) {
  const url = new URL(request.url);
  const cors = corsHeaders(request, env);
  if (request.method === "OPTIONS") {
    if (!allowedOrigin(request, env)) return new Response(null, { status: 403 });
    return new Response(null, { status: 204, headers: cors });
  }

  if (url.pathname === "/auth/login" && request.method === "GET") {
    const state = randomToken();
    const verifier = randomToken(48);
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    const stateCookie = await makeStateCookie(state, verifier, env);
    const redirect = new URL("https://github.com/login/oauth/authorize");
    redirect.searchParams.set("client_id", env.GITHUB_APP_CLIENT_ID);
    redirect.searchParams.set("redirect_uri", `${url.origin}/auth/callback`);
    redirect.searchParams.set("state", state);
    redirect.searchParams.set("code_challenge", challenge);
    redirect.searchParams.set("code_challenge_method", "S256");
    redirect.searchParams.set("allow_signup", "false");
    return new Response(null, {
      status: 302,
      headers: { Location: redirect.toString(), "Set-Cookie": `pwi_oauth=${encodeURIComponent(stateCookie)}; HttpOnly; Secure; SameSite=Lax; Path=/auth/callback; Max-Age=600` },
    });
  }

  if (url.pathname === "/auth/callback" && request.method === "GET") {
    const editorUrl = new URL("/" + env.GITHUB_REPO + "/", env.EDITOR_ORIGIN).href;
    const saved = await readStateCookie(cookie(request, "pwi_oauth"), env);
    if (!saved || saved.state !== url.searchParams.get("state") || !url.searchParams.get("code")) {
      return new Response(null, { status: 302, headers: { Location: `${editorUrl}?auth=failed`, "Set-Cookie": "pwi_oauth=; HttpOnly; Secure; SameSite=Lax; Path=/auth/callback; Max-Age=0" } });
    }
    try {
      const tokens = await githubTokenRequest({ grant_type: "authorization_code", code: url.searchParams.get("code"), redirect_uri: `${url.origin}/auth/callback`, code_verifier: saved.verifier }, env);
      const user = await requireEditor(tokens.access_token, env);
      if (!user) return new Response(null, { status: 302, headers: { Location: `${editorUrl}?auth=denied`, "Set-Cookie": "pwi_oauth=; HttpOnly; Secure; SameSite=Lax; Path=/auth/callback; Max-Age=0" } });
      const params = new URLSearchParams({ github_access_token: tokens.access_token, github_refresh_token: tokens.refresh_token || "", github_expires_in: String(tokens.expires_in || 28800) });
      return new Response(null, { status: 302, headers: { Location: `${editorUrl}?v=${Date.now()}#${params}`, "Set-Cookie": "pwi_oauth=; HttpOnly; Secure; SameSite=Lax; Path=/auth/callback; Max-Age=0", "Cache-Control": "no-store" } });
    } catch (error) {
      return new Response(null, { status: 302, headers: { Location: `${editorUrl}?auth=failed`, "Set-Cookie": "pwi_oauth=; HttpOnly; Secure; SameSite=Lax; Path=/auth/callback; Max-Age=0" } });
    }
  }

  if (url.pathname === "/auth/refresh" && request.method === "POST") {
    if (!allowedOrigin(request, env)) return json({ error: "origin_not_allowed" }, 403, cors);
    try {
      const body = await request.json();
      const tokens = await githubTokenRequest({ grant_type: "refresh_token", refresh_token: body.refresh_token }, env);
      return json(tokens, 200, cors);
    } catch (error) {
      return json({ error: error.message }, 401, cors);
    }
  }

  if (url.pathname === "/api/library" && request.method === "GET" && !request.headers.has("Authorization")) {
    try {
      return json(await readLibrary(env), 200, cors);
    } catch (error) {
      return json({ error: error.message }, 502, cors);
    }
  }

  if (!url.pathname.startsWith("/api/") || !["GET", "PUT"].includes(request.method)) return json({ error: "not_found" }, 404, cors);
  if (!allowedOrigin(request, env)) return json({ error: "origin_not_allowed" }, 403, cors);
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const user = await requireEditor(token, env);
  if (!user) return json({ error: "unauthorized" }, 401, cors);

  if (url.pathname === "/api/library" && request.method === "GET") {
    const base = `/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}`;
    const meta = await githubRequest(base + "/contents/library.json?ref=main", token);
    if (!meta.ok) return json({ error: "metadata_unavailable" }, 502, cors);
    const { sha } = await meta.json();
    const file = await githubRequest(base + "/git/blobs/" + sha, token, {
      headers: { Accept: "application/vnd.github.raw+json" },
    });
    if (!file.ok) return json({ error: "revision_unavailable" }, 502, cors);
    return json({ data: await file.json(), sha }, 200, cors);
  }

  if (url.pathname === "/api/session" && request.method === "GET") return json({ login: user.login }, 200, cors);

  if (url.pathname === "/api/library" && request.method === "PUT") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid_json" }, 400, cors); }
    if (!Array.isArray(body.data) || JSON.stringify(body.data).length > 15_000_000) return json({ error: "invalid_library" }, 400, cors);
    const current = await githubRequest(`/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/library.json`, token);
    if (!current.ok) return json({ error: "could_not_read_current_file" }, 502, cors);
    const currentFile = await current.json();
    if (!body.sha || body.sha !== currentFile.sha) return json({ error: "conflict", sha: currentFile.sha }, 409, cors);
    const commit = await githubRequest(`/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/library.json`, token, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Update works index from website", content: encodeFile(`${JSON.stringify(body.data, null, 2)}\n`), sha: currentFile.sha, branch: "main" }),
    });
    const result = await commit.json();
    if (!commit.ok) return json({ error: result.message || "github_commit_failed" }, commit.status === 409 ? 409 : 502, cors);
    return json({ sha: result.content.sha, commit: result.commit.sha }, 200, cors);
  }
  return json({ error: "not_found" }, 404, cors);
}

export default {
  async fetch(request, env) {
    try { return await handle(request, env); }
    catch { return json({ error: "internal_error" }, 500, corsHeaders(request, env)); }
  },
};
