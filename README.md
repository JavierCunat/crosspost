# Crosspost

Drop a vertical video, write the caption once, hit **Post everywhere**. A local web app (Node 18+, zero dependencies, nothing to install) that fans the upload out to Instagram Reels, Facebook Reels, TikTok and YouTube Shorts in parallel and shows per-platform progress.

```
cp .env.example .env     # fill in what you have; platforms you skip just show "not set up"
npm start                # → http://localhost:3000
```

Credentials live in `.env`; OAuth tokens for TikTok/YouTube are saved to `tokens.json` after you click **Connect** in the UI. Both are gitignored. Uploaded files are deleted from `uploads/` once a job finishes.

## What each platform does today

| Platform | Result | Why |
|---|---|---|
| Instagram Reels | Live, with caption | Graph API publishing works once your Meta app has the permission |
| Facebook Reels | Live on your Page, with caption | Same Meta app |
| TikTok | **inbox mode** (default): draft in your TikTok inbox, no caption · **direct mode**: posted with caption but private | Unaudited apps can only post private; inbox mode sidesteps that |
| YouTube Shorts | Uploaded **private**, title = first line of caption, description = full caption | Unverified Google projects are forced private until audited |

So for TikTok and YouTube the last tap is yours until the audits clear. The results panel gives you a **Copy caption** button for TikTok inbox mode and an **Open** link for YouTube.

---

## Meta setup (Instagram + Facebook) — ~20 minutes

1. Your Instagram must be a **professional account** (Creator or Business) **linked to a Facebook Page**. Instagram app → Settings → Account type & tools → switch, then link the Page under *Sharing to other apps*.
2. Create an app at https://developers.facebook.com/apps → *Other* → *Business*. Under *Add products*, add **Instagram** (the "Instagram API with Facebook Login" setup).
3. Get a **long-lived Page access token**:
   - Open the Graph API Explorer: https://developers.facebook.com/tools/explorer
   - Pick your app. Under *Permissions* add: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`, `business_management`. Click *Generate Access Token* and approve.
   - Paste that **user** token into the Access Token Debugger (https://developers.facebook.com/tools/debug/accesstoken) → *Extend Access Token* to make it long-lived (60 days).
   - Back in Explorer with the extended token, run `GET /me/accounts`. Copy the `access_token` for your Page — a Page token derived from a long-lived user token **does not expire**.
4. Put it in `.env` as `META_PAGE_TOKEN`, start the app, then open http://localhost:3000/api/meta/discover — it returns your `page_id` and `ig_user_id`. Put those in `.env` as `FB_PAGE_ID` and `IG_USER_ID`, restart.

For a personal tool you don't need App Review: as long as you have a role on the app (you're the admin), the permissions work in Development mode for your own accounts.

Rate limit: 100 API posts per Instagram account per 24 h, which you won't hit.

## TikTok setup

1. https://developers.tiktok.com/apps → *Connect an app*. Fill in name, description, category. Add a **Terms of Service** and **Privacy Policy** URL (a simple page on a personal site or GitHub Pages is fine for review).
2. Under *Add products*, add **Login Kit** and **Content Posting API**. In Content Posting API enable **Direct Post** (you still want it for later even if you use inbox mode).
3. Scopes: `user.info.basic`, `video.upload`, `video.publish`.
4. **Redirect URI must be HTTPS.** `http://localhost` is rejected. For the one-time connect:
   ```
   ngrok http 3000          # or: cloudflared tunnel --url http://localhost:3000
   ```
   Put `https://<your-tunnel-host>` in `.env` as `BASE_URL`, add `https://<your-tunnel-host>/auth/tiktok/callback` as the redirect URI in the TikTok app, restart, click **Connect** in the UI. After that you can set `BASE_URL` back to localhost — the refresh token lasts a year.
5. Add `TIKTOK_CLIENT_KEY` / `TIKTOK_CLIENT_SECRET` to `.env`. While the app is in sandbox/unreviewed state, add your own TikTok account as a **target user** in the app settings so it can authorize.
6. Submit the app for review (the regular one) so the scopes work outside sandbox. This is the first of two gates.

### TikTok audit (removes the private-only restriction)

Apply here once the app is reviewed: **https://developers.tiktok.com/application/content-posting-api**

Rules they check (from https://developers.tiktok.com/doc/content-sharing-guidelines):
- Call `creator_info/query` before every post and respect `max_video_post_duration_sec` and the returned privacy options (the app already does this).
- Show the creator's nickname ("Posting as …"), let the user pick **privacy level**, toggle **comments / duet / stitch**, and declare **branded content / your brand** with the exact consent wording TikTok specifies.
- No watermarks or promo text added to videos; caption must be editable before posting.
- Until it passes: max 5 users per 24 h, and the posting account must be set to **private** at post time (direct mode only; inbox mode has no such rule).

The demo video and the extra UI (privacy picker, interaction toggles, commercial-content disclosure) are the parts missing from this app — I kept the UI minimal for inbox mode. If you decide to go for the audit, say so and we'll add that panel, since reviewers reject apps without it.

## YouTube setup

1. https://console.cloud.google.com → new project → *APIs & Services* → enable **YouTube Data API v3**.
2. *OAuth consent screen* → External → fill name + your email. Add scopes `youtube.upload` and `youtube.readonly`. Under *Test users* add your Google account (while the app is in Testing you can use it without Google's OAuth verification; refresh tokens for testing apps expire after 7 days, so set *Publishing status* → **In production** once it works — for sensitive YouTube scopes that triggers verification, see below).
3. *Credentials* → *Create credentials* → **OAuth client ID** → Web application → authorized redirect URI `http://localhost:3000/auth/youtube/callback`. Copy the client ID/secret into `.env` as `YT_CLIENT_ID` / `YT_CLIENT_SECRET`.
4. Start the app, click **Connect** next to YouTube.

Shorts: any vertical video up to 3 minutes uploaded normally is treated as a Short; there's no separate flag. Quota: uploads have their own bucket of 100 per day.

### YouTube audit (removes forced-private)

Form: **https://support.google.com/youtube/contact/yt_api_form** — choose *Complete a compliance audit*, apply "as an individual", org name "self", and list your Google Cloud **project number** (Cloud Console → project settings). You'll need a URL for the "API client" — point it at a GitHub repo README or a simple page describing the tool — and a short screen recording of the upload flow. Expect a few days to a couple of weeks of email back-and-forth. Separately, publishing the OAuth consent screen with the `youtube.upload` scope triggers Google's OAuth **verification** (brand check + the same privacy policy URL); that's a different queue from the API audit. Reference: https://developers.google.com/youtube/v3/docs/videos/insert

---

## Layout

```
server.js          express app: /api/status, /api/post, /api/jobs/:id, OAuth routes
lib/meta.js        Instagram Reels + Facebook Reels (resumable uploads)
lib/tiktok.js      TikTok inbox / direct post, chunked upload, token refresh
lib/youtube.js     YouTube resumable upload (raw REST)
lib/http.js        .env loader, static files, streaming multipart parser
lib/util.js        token store, helpers
public/index.html  the UI (no build step)
```

Captions: Instagram and Facebook get the full text. YouTube gets the first non-empty line as the title (max 100 chars) and the full text as the description. TikTok direct mode gets the full text as the post title (max 2200).
