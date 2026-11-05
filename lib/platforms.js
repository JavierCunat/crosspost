// The platform registry. Every destination implements the same small interface, so the server,
// the CLI and the setup script can treat them uniformly. To add a platform: write lib/<name>.js,
// then add one entry here.
//
//   key          short id used in URLs, the CLI and the UI
//   name         display name
//   auth         (optional) which auth provider this platform uses. Several platforms can share one
//                (Instagram and Facebook both use "meta"). The server exposes /auth/<auth> for it.
//   configured() true when the credentials the platform needs are present in .env
//   connected()  true when it can post right now (token saved / pasted)
//   describe(st) one plain sentence for the UI about what posting does on this platform
//   limit        caption length cap
//   publish()    ({ filePath, caption, onProgress, baseUrl }) → { id, url, note, copyCaption? }
//
// Auth providers (keyed by `auth`):
//   configured() can the Connect flow run (client id/secret present)
//   authUrl(baseUrl), exchangeCode(code, baseUrl)

import { metaConfigured, metaConnected, metaAuthAvailable, metaAuthUrl, metaExchangeCode, postInstagramReel, postFacebookReel } from "./meta.js";
import { tiktokConfigured, tiktokConnected, tiktokAuthUrl, tiktokExchangeCode, postTikTok } from "./tiktok.js";
import { youtubeConfigured, youtubeConnected, youtubeAuthUrl, youtubeExchangeCode, postYouTubeShort } from "./youtube.js";

export const AUTH = {
  meta:    { configured: metaAuthAvailable, authUrl: metaAuthUrl,    exchangeCode: metaExchangeCode,    label: "Facebook / Instagram" },
  tiktok:  { configured: tiktokConfigured,  authUrl: tiktokAuthUrl,  exchangeCode: tiktokExchangeCode,  label: "TikTok" },
  youtube: { configured: youtubeConfigured, authUrl: youtubeAuthUrl, exchangeCode: youtubeExchangeCode, label: "YouTube" },
};

export const PLATFORMS = [
  {
    key: "instagram", name: "Instagram Reels", auth: "meta", limit: 2200,
    configured: metaConfigured, connected: () => metaConnected("instagram"),
    describe: () => "Posts to your profile.",
    publish: postInstagramReel,
  },
  {
    key: "facebook", name: "Facebook Reels", auth: "meta", limit: 63206,
    configured: metaConfigured, connected: () => metaConnected("facebook"),
    describe: () => "Posts to your Page.",
    publish: postFacebookReel,
  },
  {
    key: "tiktok", name: "TikTok", auth: "tiktok", limit: 2200,
    configured: tiktokConfigured, connected: tiktokConnected,
    describe: () => (process.env.TIKTOK_MODE || "inbox") === "direct"
      ? "Posts privately with your caption. You switch it to public in TikTok."
      : "Lands in your TikTok inbox. You paste the caption and post.",
    publish: postTikTok,
  },
  {
    key: "youtube", name: "YouTube Shorts", auth: "youtube", limit: 5000,
    configured: youtubeConfigured, connected: youtubeConnected,
    describe: () => (process.env.YT_PRIVACY || "private") === "public"
      ? "Posts publicly."
      : `Uploads as ${process.env.YT_PRIVACY || "private"}. You make it public in Studio.`,
    publish: postYouTubeShort,
  },
];

export const byKey = Object.fromEntries(PLATFORMS.map((p) => [p.key, p]));

// Snapshot of every platform's state, shaped for the UI / CLI / setup script.
export function status() {
  return Object.fromEntries(
    PLATFORMS.map((p) => {
      const configured = p.configured();
      const connected = configured && p.connected();
      const canConnect = configured && !connected && AUTH[p.auth]?.configured();
      return [p.key, { name: p.name, auth: p.auth, configured, connected, canConnect, detail: p.describe(), limit: p.limit }];
    })
  );
}
