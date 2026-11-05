# Crosspost

Post one vertical video and one caption to **Instagram Reels, Facebook Reels, TikTok and YouTube Shorts** at once. Runs on your own machine, zero dependencies, nothing to install beyond Node.

Two ways to use it, same engine underneath:

```
npm start                                   # web app at http://localhost:3000 — drop a video, write, post
node cli.js clip.mp4 --caption "hello"      # terminal — same thing, scriptable
```

## Quick start

```
git clone https://github.com/JavierCunat/crosspost.git && cd crosspost
npm run setup        # checks Node ≥ 18, creates .env, tells you what each platform still needs
npm start            # open http://localhost:3000, click Connect next to each platform
```

You don't need all four. Start with whichever you have credentials for; the others just show as "not set up".

| Platform | What you need | Time | What a post does |
|---|---|---|---|
| Instagram Reels | Instagram professional account linked to a Facebook Page, plus a Meta app | ~15 min | Goes live with your caption |
| Facebook Reels | Same Meta app (comes free with the above) | 0 | Goes live on your Page |
| TikTok | A TikTok developer app in **sandbox** mode | ~15 min + a one-time HTTPS tunnel | Lands in your TikTok inbox as a draft; you paste the caption and tap Post |
| YouTube Shorts | A Google Cloud project with an OAuth client | ~10 min | Uploads **private**; you flip it to public in Studio |

TikTok and YouTube land as draft/private because both platforms force that until an app passes their review. For a personal tool it's still most of the work done: the video is uploaded and the title/description are in place. Links to the review forms are at the bottom if you want to go all the way.

## How it works

![Architecture: two front doors, one core, four platform lanes](docs/architecture.svg)

The browser (or the CLI) hands one video and one caption to `lib/crosspost.js`, which runs every selected platform **in parallel**: they share nothing except the read-only file, so total time is the slowest platform rather than the sum, and one failure never affects the others. Inside each platform the API steps run in order, because each needs the id the previous step returned. The four platforms turn out to be three upload protocols: Meta is *create-then-fill* (get a container id, POST the bytes, publish), TikTok is *init-then-chunk* (declare size and chunk plan, PUT byte ranges), YouTube is a *resumable session* (POST metadata, PUT bytes to the session URL).

An editable version of the diagram is in [`docs/architecture.drawio`](docs/architecture.drawio) (open at app.diagrams.net).

Credentials live in `.env`; OAuth tokens land in `tokens.json` after you click Connect. Both are gitignored. Uploaded files are deleted from `uploads/` once a job finishes.

### Adding a platform

Write `lib/<name>.js` exporting `configured()`, `connected()`, `publish({ filePath, caption, onProgress })`, and if it uses OAuth, `authUrl(baseUrl)` and `exchangeCode(code, baseUrl)`. Register it in `lib/platforms.js`. The UI, CLI, status endpoint and `/auth/<name>` routes pick it up automatically.

## Options and quality

The Options panel only shows switches the APIs actually honor:

- **Instagram** — show on profile grid (`share_to_feed`), allow comments (set right after publishing). Remix/share permissions follow your account settings; the API has no per-post switch. Facebook Reels has no per-post options.
- **TikTok** — *Draft to inbox* (default; you choose privacy, comments etc. in the app when you post) or *Post directly*, which exposes who-can-view (options come from TikTok's `creator_info` for your account), comments, Duet, Stitch, the Your-brand / Branded-content disclosures and the AI-content flag. Direct posts stay "Only me" until the app passes TikTok's audit.
- **YouTube** — visibility, notify subscribers, altered/synthetic-content disclosure, made-for-kids. Caption hashtags become tags. Comment settings aren't in the Data API; your channel default applies.

There is no "upload quality" setting anywhere: every platform re-encodes what you send, so the source file is the only lever. The file info shows resolution, bitrate and duration and flags anything under 1080p or under ~8 Mbps (20 Mbps for 4K). Export at 1080×1920 or 2160×3840, H.264 or H.265, 8–12 Mbps (or higher), AAC audio, and let the platforms downscale.

From the CLI, pass the same options as JSON: `node cli.js clip.mp4 --caption "…" --options opts.json` with e.g. `{"youtube":{"privacy":"unlisted","notifySubscribers":true},"tiktok":{"mode":"direct","privacy":"SELF_ONLY"},"instagram":{"shareToFeed":false}}`.

---

## Platform setup

### Meta (Instagram + Facebook)

Prerequisite for both routes: your Instagram must be a **professional** account (Creator or Business) **linked to a Facebook Page** you admin. Instagram app → Settings → Account type and tools → Switch to professional; then link the Page under Accounts Center → Sharing across profiles. If you have no Page, create one (nobody has to follow it).

**Connect button (recommended)**

1. developers.facebook.com/apps → Create App → use case *Other* → type *Business*. Add the **Instagram** product ("API setup with Facebook login") and the **Manage everything on your Page** use case.
2. In each use case's *Customize* page, add these permissions: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`, `business_management`. They'll show "Ready for testing", which is all a personal app needs.
3. Under *Facebook Login for Business → Settings*, add `http://localhost:3000/auth/meta/callback` to *Valid OAuth Redirect URIs*.
4. *App settings → Basic*: copy **App ID** and **App Secret** into `.env` as `META_APP_ID` / `META_APP_SECRET`.
5. `npm start`, click **Connect** next to Instagram, approve, pick your Page and Instagram account. The app derives a Page token that never expires and saves it to `tokens.json`.

**Manual (paste a token)**

Do steps 1–2 above, then in developers.facebook.com/tools/explorer select your app, add the six permissions, *Generate Access Token*. Paste it into developers.facebook.com/tools/debug/accesstoken → *Extend Access Token*. With the extended token back in Explorer run `GET me/accounts` and copy your Page's `access_token` into `.env` as `META_PAGE_TOKEN`. Start the app, open http://localhost:3000/api/meta/discover, and copy `page_id` / `ig_user_id` into `.env` as `FB_PAGE_ID` / `IG_USER_ID`.

Instagram allows 100 API posts per account per 24 h.

### TikTok

1. developers.tiktok.com/apps → *Connect an app* → Individual → type *Other*. App names are global, so pick something unique.
2. Open the **Sandbox** tab → *Create Sandbox*. Everything below happens in the sandbox; it works with your own account and needs no review.
3. *Add products*: **Login Kit** and **Content Posting API** (turn on *Direct Post* too). Scopes `user.info.basic`, `video.upload`, `video.publish` appear automatically.
4. Fill the required basics: icon (1024×1024), category, description, Terms and Privacy URLs (any page you control), *Web* platform + website URL.
5. **Redirect URI must be HTTPS and not localhost.** For the one-time sign-in, run a tunnel:
   ```
   brew install cloudflared && cloudflared tunnel --url http://localhost:3000
   ```
   Put the printed `https://….trycloudflare.com` in `.env` as `BASE_URL`, and add `https://….trycloudflare.com/auth/tiktok/callback` as the Login Kit redirect URI. *Apply changes*.
6. *Sandbox settings → Target users → Add account*: log in with the TikTok account you post from.
7. Copy the sandbox **Client key / Client secret** into `.env` as `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET`. `npm start`, click **Connect** next to TikTok, approve.
8. Set `BASE_URL` back to `http://localhost:3000`, restart, close the tunnel. The refresh token lasts a year.

`TIKTOK_MODE=inbox` (default) sends a draft to your TikTok inbox. `direct` posts with the caption attached but forced private until the app passes TikTok's audit, and requires your account to be set private while posting — inbox is the practical choice.

### YouTube

1. console.cloud.google.com → new project → *APIs & Services → Library* → enable **YouTube Data API v3**.
2. *Google Auth Platform → Get started*: app name, your email, audience **External**, contact email, agree. Under *Audience → Test users* add your own Google account (required while the app is in Testing).
3. *Clients → Create client* → **Web application** → authorized redirect URI `http://localhost:3000/auth/youtube/callback`. Copy the client ID and secret into `.env` as `YT_CLIENT_ID` / `YT_CLIENT_SECRET`.
4. `npm start`, click **Connect** next to YouTube Shorts. You'll see Google's "app isn't verified" screen (expected in Testing): Advanced → Go to Crosspost → allow.

Shorts need no flag: a vertical video up to 3 minutes is filed as a Short. Uploads have their own quota of 100 per day.

---

## Going fully public on TikTok and YouTube

- **TikTok Content Posting audit** — developers.tiktok.com/application/content-posting-api. Lifts the private-only rule. Reviewers require a posting UI with a privacy picker, comment/duet/stitch toggles and the branded-content disclosure (not built here yet), plus a demo video.
- **YouTube API compliance audit** — support.google.com/youtube/contact/yt_api_form. Choose *Complete a compliance audit*, apply as an individual, list your Cloud project number. Separately, publishing the OAuth consent screen triggers Google's OAuth verification.

## Layout

```
server.js           web front door: static UI, /api/post, /api/jobs/:id, generic /auth/:provider
cli.js              terminal front door: node cli.js video.mp4 --caption "…" [--to a,b]
setup.js            npm run setup — readiness check
lib/crosspost.js    the core: run selected platforms in parallel, report progress
lib/platforms.js    registry + status()
lib/meta.js         Instagram + Facebook (create-then-fill uploads, Connect flow)
lib/tiktok.js       TikTok (init-then-chunk; ≤64 MB = one chunk, else 64 MB chunks)
lib/youtube.js      YouTube (resumable session)
lib/http.js         .env loader, static files, streaming multipart parser
lib/util.js         token store, helpers
public/             index.html, app.js, icon.png
```

Captions: Instagram and Facebook get the full text. YouTube uses the first non-empty line as the title (≤100 chars) and the full text as the description. TikTok direct mode uses the full text as the post title (≤2200); inbox mode has no caption, you paste it in the app.
