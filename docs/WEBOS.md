# LG webOS setup guide

Two supported deployment styles. **Start with the browser**; add the native
icon later if you want it on the home screen.

---

## Option 1 — webOS browser (recommended, zero tooling)

1. Deploy Nebula (see docs/DEPLOYMENT.md) so it's reachable from your TV —
   LAN (`http://192.168.x.x:3000`) or HTTPS (`https://tv.example.com`).
2. On the TV: open the **web browser app**, enter the URL.
3. Bookmark it / add to favorites for one-press launch.

**Remote behavior in the browser** (verified against LG's developer docs):

| Input | Effect |
| --- | --- |
| Magic Remote D-pad | Arrow keys → Nebula's spatial navigation |
| OK button | Enter/click → activates the focused card or button |
| Back button | Browser history back → exits player/overlays (every page is a history entry) |
| Pointer (shake remote) | Mouse hover → focuses elements; the search field opens the on-screen keyboard |
| Number/color keys | Unused |

**Notes:**
- The app is a normal web page — the browser's own Back/URL bar remain.
- Older UM-series TVs can run webOS 4.x with Chromium 53. Nebula's current
  Tailwind 4 build is not compatible with that browser (Tailwind 4 requires
  Chrome 111+). The app now uses Tailwind 3.4 and a legacy PostCSS build to
  restore the base layout on older browsers. Some newer CSS features still
  need device testing; use the actual TV for final validation.
- LG's official web-engine table lists Chromium 53 for webOS TV 4.x:
  https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine

## Option 2 — Hosted web app (home-screen icon, IPK)

A thin shell that lives on the TV and redirects to your deployment. Requires
**Developer Mode** (free, per-session) on the TV.

### 1. Enable Developer Mode on the TV

1. LG Content Store → install **Developer Mode** app → sign in with an LG
   Developer account (create at webostv.developer.lge.com)
2. Enable Dev Mode (TV reboots; session lasts ~50 h — extend from the phone
   app or re-enable later)

### 2. Package and install

On your computer:

```bash
npm i -g @webos-tools/cli          # community ares CLI (LG's ares-cli also works)
./scripts/package-webos.sh https://tv.example.com

# connect to the TV (Dev Mode app shows the TV name; passphrase prompt appears
# on first pairing):
ares-setup-device                  # add device, host: <TV-ip>:9922, user: prisoner
ares-install --device <device> webos/build/*.ipk
ares-launch --device <device> com.nebula.tv
```

The IPK is a redirect shell (verified approach for hosted web apps per LG
docs) — updates to Nebula appear instantly without re-packaging, because the
shell always points at your server.

### 3. What you get

- A "Nebula" icon on the home screen
- Fullscreen without the browser chrome
- `Escape`/`Back` behave like in-browser (461 handled by the app + system)

### Sideload vs LG Content Store

Retail TVs cannot install arbitrary IPKs without Dev Mode. Distributing via
the LG Seller Store requires LG review — unnecessary for a personal app.

## Switching embedded audio tracks

Nebula's player has an **Audio** control when the current video exposes more
than one embedded audio track. Choose a track such as English, Telugu, or
Hindi while the movie is playing; Nebula switches the track in the same file,
keeps the playback position, and does not request another Telegram source.

The player uses the standard `HTMLVideoElement.audioTracks` interface and
enables only the selected track. LG's webOS developer community confirms this
interface on webOS TV 3.0 and later:
https://forum.webostv.developer.lge.com/t/video-multi-audio/24156

**Compatibility notes:**
- The selector appears only when the TV browser reports at least two audio
  tracks. If it is absent, the browser may not expose the file's track list.
- Track switching depends on the media container, codecs, and audio-track
  metadata. A file containing multiple tracks is not enough if the TV cannot
  decode its audio formats.
- Test with the actual LG TV and a known multi-audio file. Emulator behavior
  is not a substitute for device testing.

## Video codecs on webOS (important for 4K)

From LG's official AV specifications (webostv.developer.lge.com):

| Codec / container | Support |
| --- | --- |
| MP4 + H.264 + AAC | ✅ all models/versions — **the safe default** (FHD up to L4.2/40 Mbps; 4K@30 on UHD models) |
| HEVC (H.265) | ✅ webOS 4+ models; **4K@60 on UHD models** (Main/Main10) |
| VP9 / AV1 | newer UHD models (8K: AV1/HEVC) |
| MKV container | ❌ not supported in the browser `<video>` element |
| WebM | unverified — prefer MP4 |
| HDR | not verified in browser playback — assume SDR |

Practical guidance:

- **4K playback**: use MP4 with H.264 (4K@30) or HEVC (4K@60, UHD models).
  The player shows a clear error overlay when a codec/container is not
  supported.
- Telegram 4K uploads are often HEVC in **MKV** — those will not play
  in-browser. Pick an MP4 source when available (the source picker shows
  the codec).
- Use the built-in **Jellyfish Bitrate Test** (Demo Mode) to sanity-check
  your TV's decode + network throughput before streaming real 4K.

## Fullscreen behavior

LG's official guidance is CSS-based fullscreen (fixed-position video at
100% viewport). Nebula does exactly that for the player route, plus a
best-effort `requestFullscreen()` (with webkit fallback) when playback
starts on engines that support it (webOS 22+).

## Alternative runtime: WebOS-Chromium

The community [WebOS-Chromium](https://github.com/sarahahzub/WebOS-Chromium)
project ports a modern desktop Chromium (Chromium 151, GPU rendering,
NDL hardware video up to 1080p60) to webOS 4.4+ TVs as a Dev-Mode IPK /
Homebrew Channel app. It's a heavier alternative if your TV's built-in
browser is too old for something you need — not required for Nebula.

## Troubleshooting on the TV

| Symptom | Fix |
| --- | --- |
| Remote Back does nothing on a page | Back maps to browser history; from the home entry there's nothing to go back to (by design) |
| On-screen keyboard doesn't appear | Click the search field with the Magic Remote pointer; focus + click triggers it |
| Video plays but no audio | AAC in MP4 is the safe combo; DTS/TrueHD tracks often unsupported in-browser |
| 4K stutter | See "Watching 4K" in the README — network throughput or codec level |
| App icon gone after TV reboot | Dev Mode session expired — re-enable in the Developer Mode app |
