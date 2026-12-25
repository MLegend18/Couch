# Couch — watch together, go live together

A web app where friends join a room, watch YouTube videos in sync, chat, throw emoji reactions, and go live with their camera or screen.

## Run it on your computer

1. Install Node.js 18 or newer (https://nodejs.org).
2. In this folder, run:
   ```
   npm install
   npm start
   ```
3. Open http://localhost:3000, type a name, and join a room.
4. To try it with yourself, open a second browser window to the same room link.

Friends on other computers can't reach `localhost`. To use it with them, put it online (below).

## Put it online (free)

Render (https://render.com) works well and gives you HTTPS, which browsers require before they'll use a camera or screen share.

1. Put this folder in a GitHub repository.
2. On Render: **New → Web Service**, then pick the repository.
3. Build command: `npm install`. Start command: `npm start`. Instance type: Free.
4. Once it deploys, share the `https://….onrender.com` link.

Free Render services go to sleep when no one is using them, so the first visit after a break takes about 30 seconds to load.

## Features

- **Rooms** with invite links, chat, and pop-up banners when people join, leave, or go live
- **Watch videos in sync** with Couch's own player controls (play/pause, seek, volume, full screen). Works with:
  - **YouTube** (videos, Shorts, live)
  - **Vimeo** (including unlisted links)
  - **Twitch** (past broadcasts/VODs, and live channels: everyone watches live together)
  - **Google Drive** (shared as "Anyone with the link", under about 100 MB) and **Dropbox** share links
  - **Any direct video link**: .mp4, .webm, .mov, or .m3u8 streams
  - Netflix, Hulu, Disney+, Prime, Max, TikTok, Instagram, Facebook and X don't let other websites play their videos. Use **Share screen** on a computer for those (note: Netflix-style paid services usually show black when screen-shared).
- **Go live** with camera or screen: up to 4 people at once. While live you can **mute your mic** (button or the M key) and **turn your camera off / hide your screen**; everyone sees a 🔇 or "Camera off" on your tile. Camera tiles take the shape of the camera (tall for phones), swipe sideways on phones, and **tap any camera to make it big** (full screen on phones, over the video on computers). A **shared screen goes straight into the big video window** for everyone; the 📺 button on any live tile moves it into (or out of) the big window.
- **Reactions:** quick emoji bar (remembers your recent ones), a full emoji drawer (including a 🌶️ Spicy section), and **meme reactions**: upload your own memes to the room, or search GIFs
- **Do things to people:** click anyone's name (top bar or chat) to hit them with a pie, slap them with a wet fish, Uno-reverse them, send a gift emoji, or give them an award. It shows in chat ("Shawn hits Bob in the face with a pie") and the target gets a full-screen effect. Gifts and awards collect on each person's shelf; award winners get a 🏆 next to their name.
- **Holiday mode:** twinkling Christmas lights across the top and falling snow, on automatically Dec 1 – Jan 6 (switch either off in 🎨 Customize → Holiday).
- **Customize** (🎨 button): color themes plus your own colors, dark or light mode, your chat name color, font, bold, text size, and a custom entrance line for your join banner

## Add your own actions and awards

Everything in the click-a-name menu comes from `public/actions.json`. Add a line to `awards` (or `actions`) like:

```json
{ "id": "couch-potato", "emoji": "🥔", "label": "Couch Potato", "text": "{from} gives {to} the Couch Potato award", "effect": "award" }
```

- `id`: unique, lowercase, no spaces
- `{from}` / `{to}` become people's names
- `effect`: `splat` (add a `color`), `shake`, `hearts`, `rain`, `pop`, `spin`, or `award`

Commit the change to GitHub and Render updates the site automatically.

## Turn on GIF search (optional, free)

Uploading your own memes works out of the box. To also search GIFs:

1. Make a free account at https://developers.giphy.com and create an **API** app (not SDK). Copy its API key.
2. In Render, open your service → **Environment** → add `GIPHY_API_KEY` with that key → **Save Changes**.

A **GIFs** tab then appears in the Memes panel.

## How it works

| Piece | How |
|---|---|
| Rooms, chat, reactions, join banners | Socket.IO in `server.js` |
| Synced video | Every viewer plays the video on their own device (`public/players.js` handles YouTube, Vimeo, Twitch and plain video files behind one interface). The server only keeps track of play, pause and the current time, so people who join late land at the right spot. Only real button presses change the room, so one person's slow connection or buffering never pulls everyone else back; a viewer who falls more than 2.5 seconds behind is gently caught up (at most every 8 seconds). |
| Go live | WebRTC: video goes straight from the streamer's browser to each viewer's browser. The server only passes the connection setup messages between them. Up to 4 people can be live at once, each in their own tile. |

Files: `server.js` (the server), `public/index.html`, `public/style.css`, `public/app.js` (rooms, sync, chat, live video), `public/features.js` (player controls, themes, chat styles, emojis, memes).

## Known limits of this first version

- **Live audience size:** each person who's live sends a separate copy of their video to every viewer, so it works best for small groups (about 2 to 6 people). Couch caps each copy's quality (camera at 720p, upload split fairly between viewers) so phones don't choke. For bigger audiences, swap the WebRTC part for a media service such as LiveKit, Agora or Mux.
- **Phones on cell data, and some networks, block live video** unless the app has a relay (TURN) server. To turn one on for free:
  1. Sign up at https://www.metered.ca/tools/openrelay/ (free: 20 GB of relay traffic a month).
  2. In the Metered dashboard, note your **app name** (the part before `.metered.live`) and your **TURN API key**.
  3. In Render, open your service → **Environment** → add `METERED_APP` (the app name) and `METERED_API_KEY` (the key), then save. Render restarts the app on its own.
- **Phones can go live with the camera only**, not screen share. And links opened inside Instagram, Messenger, Snapchat and similar apps usually block the camera, so the app tells people to open the link in Safari or Chrome instead.
- **Anyone in a room can control playback.** A host-only mode would be a good next feature.
- **Nothing is saved on the server.** A room, its chat and its uploaded memes disappear when the last person leaves. Themes and chat styles are saved on each person's own device.
- **Some YouTube videos can't be embedded**, because their owners have turned embedding off.
