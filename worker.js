const BASE = "https://dsmc-enhance.dogshitmooncoin.workers.dev";
const CALLBACK = BASE + "/auth/callback";

function random() {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(32)),
    b => b.toString(16).padStart(2, "0")
  ).join("");
}

function cookie(name, value, age = 600) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
}

function getCookie(request, name) {
  return (request.headers.get("Cookie") || "")
    .split(";")
    .map(v => v.trim())
    .find(v => v.startsWith(name + "="))
    ?.slice(name.length + 1);
}

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    try {

      if (
        url.pathname === "/share" ||
        url.pathname === "/share.html"
      ) {
        const assetURL = new URL(
          "/share.html", BASE
        );

        const asset = await env.ASSETS.fetch(
          new Request(assetURL.toString())
        );

        if (!asset.ok) {
          return asset;
        }

        const headers = new Headers(asset.headers);

        headers.set(
          "Content-Type",
          "text/html; charset=UTF-8"
        );

        headers.set(
          "Content-Disposition",
          "inline"
        );

        headers.set(
          "Cache-Control",
          "no-store"
        );

        return new Response(asset.body, {
          status: asset.status,
          headers
        });
      }

      if (url.pathname === "/api/stats") {
        const row = await env.DB.prepare(
          "SELECT COUNT(*) AS total FROM contributors"
        ).first();

        return json({ total: row.total });
      }

      if (url.pathname === "/auth/login") {
        const state = random();
        const verifier = random();

        const hash = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(verifier)
        );

        const challenge = btoa(
          String.fromCharCode(...new Uint8Array(hash))
        )
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/, "");

        const auth = new URL(
          "https://x.com/i/oauth2/authorize"
        );

        auth.search = new URLSearchParams({
          response_type: "code",
          client_id: env.X_CLIENT_ID,
          redirect_uri: CALLBACK,
          scope: "tweet.read users.read",
          state,
          code_challenge: challenge,
          code_challenge_method: "S256"
        }).toString();

        const headers = new Headers({
          Location: auth.toString(),
          "Cache-Control": "no-store"
        });

        headers.append(
          "Set-Cookie",
          cookie("dsmc_state", state)
        );

        headers.append(
          "Set-Cookie",
          cookie("dsmc_verifier", verifier)
        );

        return new Response(null, {
          status: 302,
          headers
        });
      }

      if (url.pathname === "/auth/callback") {
        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");

        const savedState = getCookie(
          request, "dsmc_state"
        );

        const verifier = getCookie(
          request, "dsmc_verifier"
        );

        if (
          !code ||
          !state ||
          !savedState ||
          state !== savedState ||
          !verifier
        ) {
          return new Response(
            "Authentication cancelled or expired. Please try again.",
            { status: 400 }
          );
        }

        const credentials = btoa(
          env.X_CLIENT_ID + ":" + env.X_CLIENT_SECRET
        );

        const tokenResponse = await fetch(
          "https://api.x.com/2/oauth2/token",
          {
            method: "POST",
            headers: {
              Authorization: "Basic " + credentials,
              "Content-Type":
                "application/x-www-form-urlencoded"
            },
            body: new URLSearchParams({
              code,
              grant_type: "authorization_code",
              redirect_uri: CALLBACK,
              code_verifier: verifier
            })
          }
        );

        if (!tokenResponse.ok) {
          return new Response(
            "X token exchange failed: " +
            tokenResponse.status,
            { status: 502 }
          );
        }

        const token = await tokenResponse.json();

        const userResponse = await fetch(
          "https://api.x.com/2/users/me",
          {
            headers: {
              Authorization:
                "Bearer " + token.access_token
            }
          }
        );

        if (!userResponse.ok) {
          return new Response(
            "X account verification failed: " +
            userResponse.status,
            { status: 502 }
          );
        }

        const user = await userResponse.json();
        const id = user.data?.id;

        if (!id) {
          return new Response(
            "Unable to verify X account.",
            { status: 400 }
          );
        }

        const result = await env.DB.prepare(
          "INSERT OR IGNORE INTO contributors (x_user_id) VALUES (?)"
        ).bind(id).run();

        const added = result.meta.changes > 0;

        const headers = new Headers({
          Location: BASE + "/?result=" +
            (added ? "enhanced" : "already"),
          "Cache-Control": "no-store"
        });

        headers.append(
          "Set-Cookie",
          cookie("dsmc_state", "", 0)
        );

        headers.append(
          "Set-Cookie",
          cookie("dsmc_verifier", "", 0)
        );

        return new Response(null, {
          status: 302,
          headers
        });
      }

      return env.ASSETS.fetch(request);

    } catch (error) {
      console.error(error);

      return json({
        error: "Something went wrong."
      }, 500);
    }
  }
};
