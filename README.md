# Playlist Video Maker (website)

A website for making music playlist videos: add songs and a photo, choose a
template, edit the text and colours with a live preview, and export an MP4.
The visitor's own browser makes the video, so no server is needed and no song
is uploaded.

## Run it

Needs [Node.js](https://nodejs.org) 20.19 or newer.

```bash
npm install
npm run dev        # open the address it prints
```

## Put it online

```bash
npm run build      # creates dist/
```

Upload the contents of `dist/` to any static host (Vercel, Netlify, Cloudflare Pages,
GitHub Pages or normal web hosting). It must use **https**, because browsers only
allow video export on secure sites. On Vercel or Netlify the build command is
`npm run build` and the output folder is `dist`.

## What it does

- YouTube 16:9 and TikTok 9:16, 1080p or 720p, 24 fps
- Song titles and order come from file names such as `01 - បងក្រ.mp3`, and can be edited
- Five templates, plus "Save template" for your own styles
- Cover flow and STHEA AI Song have a background that moves and lights up with the music
- Shorts for TikTok: one part of one song, under 2 minutes. The first song is used
  unless another is chosen in the Short tab
- Thumbnail maker: three series styles, your photo and logo. YouTube 1280 × 720, or
  TikTok 1080 × 1920
- Glass, solid or no list background; bars, wave or dots; any colour; two Khmer fonts
- A 12-second test clip before a long export
- YouTube chapters to copy after a full export
- Songs, photo and settings are remembered in the same browser

Export needs a recent browser; Chrome or Edge on a computer is the best choice.
For a whole video, Chrome and Edge first ask where to save it and write straight to
disk, so very long videos do not fill the memory.

## Where to change things

```text
src/
├── main.tsx         Starts the website
├── App.tsx          The editor screen
├── types.ts         Shared types
├── components/      Export window, thumbnail maker, Short tab and form controls
├── hooks/           Music player for the preview
├── video/           Everything that makes the picture and the MP4
│   └── templates/   One file per template design
├── utils/           Drawing helpers, photo loading and saved work
└── styles/          Design of the website
```

| To change                             | Open                     |
| ------------------------------------- | ------------------------ |
| Template list, colours, starting text | `src/video/themes.ts`    |
| How a template looks                  | `src/video/templates/`   |
| Drawing of every frame                | `src/video/renderer.ts`  |
| Making the MP4                        | `src/video/exporter.ts`  |
| Measuring songs for the spectrum      | `src/video/audio.ts`     |
| Thumbnail designs and series colours  | `src/video/thumbnail.ts` |
| Length limits of a short              | `src/utils/short.ts`     |
| What the browser remembers            | `src/utils/storage.ts`   |
| Demo picture and music (placeholders) | `public/demo/`           |

Use songs and photos you have the right to publish. Font licenses are in
`public/fonts/licenses/`.
