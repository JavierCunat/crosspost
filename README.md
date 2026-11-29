# Crosspost

Post one vertical video and one caption to **Instagram Reels, Facebook Reels, TikTok and YouTube Shorts** at once. Runs on your own computer. Zero dependencies, nothing to install beyond Node. Fork it, run it, keep your keys to yourself.

![How to use Crosspost in five steps](docs/how-to-use.svg)

## Let Claude set it up for you

Connecting the four platforms is the only fiddly part: each one wants a developer app, a few permissions, and a sign-in. If you have [Claude](https://claude.ai) with the **Claude in Chrome** extension, Claude can click through all of that for you while you watch, stopping only where it genuinely needs you (logging in, approving a permission screen, pasting a code from your email).

1. Install Node from [nodejs.org](https://nodejs.org) and download this repo (green **Code** button → **Download ZIP**, unzip it somewhere like Documents).
2. In Chrome, sign in to Facebook, Instagram, TikTok and Google with the accounts you post from.
3. Open [claude.ai](https://claude.ai), make sure Claude in Chrome is connected, and paste this:

> I've downloaded the Crosspost repo to `~/Documents/crosspost` (README: https://github.com/JavierCunat/crosspost). Please set up the platform connections for me following the README's "Platform setup" section, in this order: Meta (Instagram + Facebook), YouTube, then TikTok. Use Chrome to do the developer-console work yourself. Stop and tell me whenever you need me to log in, approve a permission dialog, enter a code, or run a command in Terminal, and give me the exact thing to do. Write the resulting keys into `.env` in that folder and never paste them into the chat. When everything shows as connected in `node cli.js --status`, tell me how to start the app.

4. Do what Claude asks when it asks. Budget about 45 minutes the first time, mostly waiting on the platforms.

If you'd rather do it by hand, every click is written out under **Platform setup** below.

## Quick start (by hand)

```
git clone https://github.com/JavierCunat/crosspost.git && cd crosspost
brew bundle          # macOS: installs the tools below (or install just Node and add the rest when you need them)
npm run setup        # checks Node ≥ 18 and the tools, creates .env, tells you what each platform still needs
npm start            # http://localhost:3000 — click Connect next to each platform
```

### What gets installed and why

| Tool | Needed for | Install |
|---|---|---|
| **Node 18+** | Runs the app. The only hard requirement; the app itself has zero npm dependencies. | [nodejs.org](https://nodejs.org) or `brew install node` |
| **ffmpeg** | Turning images into a vertical video: the Slides panel and TikTok photo-post links. Without it those features show a message and plain video posting still works. | `brew install ffmpeg` |
| **cloudflared** | A temporary HTTPS link to your computer. Used twice: TikTok's one-time sign-in (its redirect can't be localhost) and Instagram **trial reels**, where Instagram insists on fetching the video from a URL. No Cloudflare account needed. | `brew install cloudflared` |
| **yt-dlp** | Optional. Fetches a TikTok post's sound if TikTok's page won't hand the audio over directly. | `brew install yt-dlp` |

`brew bundle` reads the [`Brewfile`](Brewfile) in the repo and installs all four. On Windows or Linux install the same tools with your package manager; the app only needs them on your `PATH`.

Or double-click **Start Crosspost.command** (macOS) to start the app and open it in your browser.

You don't need all four platforms. Connect whichever you have; the others show as "not set up".

| Platform | What you need | Time | What a post does |
|---|---|---|---|
| Instagram Reels | Professional account linked to a Facebook Page, plus a Meta app | ~15 min | Goes live with your caption |
| Facebook Reels | The same Meta app | 0 | Goes live on your Page |
| TikTok | A TikTok developer app in **sandbox** mode | ~15 min + a one-time HTTPS tunnel | Lands in your TikTok inbox as a draft; you paste the caption and tap Post |
| YouTube Shorts | A Google Cloud project with an OAuth client | ~10 min | Uploads **private**; you flip it to public in Studio |

TikTok and YouTube land as draft/private because both platforms force that until an app passes their review. Links to the review forms are at the bottom if you want to go all the way.

## Using it

**Web app.** Drop a video on the left, write the caption under it (the first line becomes the YouTube title; the caption also previews on the video). On the right, each platform has a wire running from the video to it: click a wire to skip that platform, click the dot where the wires meet to clear or select all, click a row to open its options, drag rows to reorder. Click the video itself to pick a **cover frame** from a filmstrip or scrubber. Press **Post**. Wires turn green as each platform finishes, with a link to the result. Pick a background from the button top-left if the water isn't your thing.

**Slides to video.** Drop several images (PNG/JPEG/WebP) instead of a video and Crosspost turns them into a 1080×1920 MP4: drag to reorder, pick seconds per slide and a slide/fade/cut transition, press **Make video**, and the result loads as your video. Or paste the link of one of your TikTok photo posts into the box and Crosspost pulls the slides and the caption itself and renders the video (this uses the endpoint TikTok's embed player uses, not an official API, so it can break if TikTok changes it). **Sound:** pick the TikTok's own sound, an audio file of yours, or none; the audio is baked into the video, looped or cut to length with a fade. Instagram's API has no music library, so the track is baked into the video. For a licensed song Instagram usually recognizes the audio and links the reel to the song's page as if you'd picked it in the app; occasionally it mutes it instead (business accounts and unlicensed tracks mostly), and the panel warns when the sound isn't an original. Handy for reposting TikTok photo slides as trial Reels. Works from your phone too: start with `HOST=0.0.0.0 npm start` and the server prints a same-Wi-Fi address like `http://192.168.1.20:3000`, so you can open Crosspost on your phone, pick the slides from your camera roll and post without moving files to the computer. (By default the app only listens on your own computer; anyone who can reach it can post to your accounts, so only open it up on a network you trust.) 

**Terminal.** Same engine, scriptable:

```
node cli.js clip.mp4 --caption "first line is the YouTube title"
node cli.js clip.mp4 --caption-file caption.txt --to instagram,tiktok
node cli.js --status
```

**Caption writing (optional).** Add your own Claude API key or a local model to `.env` and a **Write for me** button appears under the caption: type one sentence about the video and it drafts a hook, a couple of lines and hashtags, which you then edit. Keys stay on your machine; the request goes straight from your computer to the API you chose.

```
ANTHROPIC_API_KEY=sk-ant-…          # console.anthropic.com, uses claude-haiku-5-5 by default
# or
OLLAMA_URL=http://localhost:11434   # ollama.com, uses llama3.2 by default
CAPTION_MODEL=                      # override the model for either
```

## Options

The Options panel (click a platform row) shows only switches the APIs honor:

- **Instagram** — post as a **trial reel** (shown to non-followers first; graduate it yourself or let Instagram share it if it performs), show on profile grid, allow comments. Trial reels use Instagram's URL upload, so the app opens a temporary Cloudflare quick tunnel for the one file (needs `brew install cloudflared`; no account required). Remix/share follow your account settings. `@mentions` in the caption are real mentions.
- **Facebook** — no per-post options; `@` is plain text.
- **TikTok** — *Draft to inbox* (default) or *Post directly*: who can view (options from TikTok's `creator_info`), comments, Duet, Stitch, brand disclosures, AI flag. `@mentions` and `#hashtags` work in direct mode. Direct posts stay "Only me" until the app passes TikTok's audit.
- **YouTube** — visibility, notify subscribers, altered/synthetic disclosure, made-for-kids. Caption hashtags become tags; `@handle` becomes a link.

**Cover frame.** Instagram and TikTok (direct mode) take the timestamp you pick; YouTube gets the frame uploaded as a custom thumbnail, which needs a phone-verified channel. Facebook has no cover parameter and picks its own.

There is no upload-quality setting on any platform; they re-encode what you send. The file info shows resolution and bitrate and flags anything under 1080p or ~8 Mbps. Export at 1080×1920 or higher, H.264/H.265, 8–12 Mbps+.

## How it works

![Architecture](docs/architecture.svg)

The browser (or the CLI) hands one video and one caption to `lib/crosspost.js`, which runs every selected platform **in parallel**: they share nothing except the read-only file, so total time is the slowest platform rather than the sum, and one failure never affects the others. Inside each platform the API steps run in order. The four platforms are three upload protocols: Meta is *create-then-fill*, TikTok is *init-then-chunk*, YouTube is a *resumable session*. Editable diagram: [`docs/architecture.drawio`](docs/architecture.drawio).

Credentials live in `.env`; OAuth tokens land in `tokens.json` after you click Connect. Both are gitignored. Uploaded files are deleted from `uploads/` once a job finishes.

### When something fails

The Terminal window running the server prints every step of every post, one line per step with a timestamp and the platform name:

```
22:41:07 [post] instagram, youtube ← clip.mp4
22:41:07 [instagram] Creating media container
22:41:09 [youtube] Uploading to YouTube
22:41:31 [instagram] Done → https://www.instagram.com/reel/…
22:41:40 [youtube] Failed: YouTube upload: HTTP 403 — The request cannot be completed because you have exceeded your quota.
```

A failed API call also prints the platform's full response, which usually names the actual problem (an expired token, a missing permission, a video Instagram rejected). For more, start with `DEBUG=1 npm start` and every API response is printed, successful ones too. The same lines appear when you use the CLI.

### Adding a platform

Write `lib/<name>.js` exporting `configured()`, `connected()`, `publish({ filePath, caption, options, onProgress })`, and if it uses OAuth, `authUrl(baseUrl)` and `exchangeCode(code, baseUrl)`. Register it in `lib/platforms.js`. The UI, CLI, status endpoint and `/auth/<name>` routes pick it up automatically.

---

## Platform setup

### Meta (Instagram + Facebook)

Prerequisite: your Instagram must be a **professional** account (Creator or Business) **linked to a Facebook Page** you admin. Instagram app → Settings → Account type and tools → Switch to professional; then link the Page under Accounts Center → Sharing across profiles. No Page? Create one; nobody has to follow it.

**Connect button (recommended)**

1. developers.facebook.com/apps → Create App → use case *Other* → type *Business*. Add the **Instagram** product ("API setup with Facebook login") and the **Manage everything on your Page** use case.
2. In each use case's *Customize* page add: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`, `business_management`. "Ready for testing" is all a personal app needs.
3. *Facebook Login for Business → Settings*: add `http://localhost:3000/auth/meta/callback` to *Valid OAuth Redirect URIs*.
4. *App settings → Basic*: copy **App ID** and **App Secret** into `.env` as `META_APP_ID` / `META_APP_SECRET`.
5. `npm start`, click **Connect** next to Instagram, approve, pick your Page and Instagram account. The app derives a Page token that never expires.

**Manual (paste a token)**

Do steps 1–2, then in developers.facebook.com/tools/explorer select your app, add the six permissions, *Generate Access Token*. Paste it into developers.facebook.com/tools/debug/accesstoken → *Extend Access Token*. With the extended token back in Explorer run `GET me/accounts` and copy your Page's `access_token` into `.env` as `META_PAGE_TOKEN`. Start the app, open http://localhost:3000/api/meta/discover, copy `page_id` / `ig_user_id` into `.env` as `FB_PAGE_ID` / `IG_USER_ID`.

### TikTok

1. developers.tiktok.com/apps → *Connect an app* → Individual → type *Other*. App names are global; pick something unique.
2. Open the **Sandbox** tab → *Create Sandbox*. Everything below is in the sandbox: it works with your own account and needs no review.
3. *Add products*: **Login Kit** and **Content Posting API** (turn on *Direct Post*). Scopes `user.info.basic`, `video.upload`, `video.publish` appear automatically.
4. Fill the required basics: icon (`public/icon.png` works), category, description, Terms and Privacy URLs (any page you control), *Web* platform + website URL.
5. **Redirect URI must be HTTPS and not localhost.** For the one-time sign-in, run a tunnel:
   ```
   brew install cloudflared && cloudflared tunnel --url http://localhost:3000
   ```
   Put the printed `https://….trycloudflare.com` in `.env` as `BASE_URL`, add `https://….trycloudflare.com/auth/tiktok/callback` as the Login Kit redirect URI, *Apply changes*.
6. *Sandbox settings → Target users → Add account*: log in with the TikTok account you post from.
7. Copy the sandbox **Client key / Client secret** into `.env` as `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET`. `npm start`, click **Connect** next to TikTok, approve.
8. Set `BASE_URL` back to `http://localhost:3000`, restart, close the tunnel. The refresh token lasts a year.

### YouTube

1. console.cloud.google.com → new project → *APIs & Services → Library* → enable **YouTube Data API v3**.
2. *Google Auth Platform → Get started*: app name, your email, audience **External**, contact email, agree. *Audience → Test users*: add your own Google account.
3. *Clients → Create client* → **Web application** → redirect URI `http://localhost:3000/auth/youtube/callback`. Copy the client ID and secret into `.env` as `YT_CLIENT_ID` / `YT_CLIENT_SECRET`.
4. `npm start`, click **Connect** next to YouTube Shorts. On Google's "app isn't verified" screen: Advanced → Go to Crosspost → allow.

---

## Going fully public on TikTok and YouTube

- **TikTok Content Posting audit** — developers.tiktok.com/application/content-posting-api. The direct-post options panel here already shows what reviewers require (privacy picker, interaction toggles, brand disclosure with TikTok's wording); you'll also need a demo video.
- **YouTube API compliance audit** — support.google.com/youtube/contact/yt_api_form. *Complete a compliance audit*, apply as an individual, list your Cloud project number.

## Layout

```
server.js           web front door: static UI, /api/post, /api/jobs/:id, /api/caption, /auth/:provider
cli.js              terminal front door
setup.js            npm run setup — readiness check
lib/crosspost.js    the core: run selected platforms in parallel, report progress
lib/platforms.js    registry + status()
lib/meta.js         Instagram + Facebook
lib/tiktok.js       TikTok
lib/youtube.js      YouTube
lib/caption.js      optional caption writing (Claude API or Ollama)
lib/slides.js       images -> vertical video via ffmpeg
lib/http.js         .env loader, static files, streaming multipart parser
lib/util.js         token store, helpers
public/             index.html, app.js, water.js (backgrounds), icon.png
docs/               how-to-use.svg, architecture.svg, architecture.drawio
Brewfile            brew bundle: node, ffmpeg, cloudflared, yt-dlp
```
