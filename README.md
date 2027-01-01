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

- Opens on a home screen with every template as a project: create, search, and right-click
  to open, upload songs, rename, duplicate or delete
- YouTube 16:9 and TikTok 9:16; export from 480p to 4K, 24–60 fps, H.264, HEVC, VP9 or AV1,
  as MP4, MOV or WebM, with the sound also as M4A or WAV, into a folder you choose
- Song titles and order come from file names such as `01 - បងក្រ.mp3`, and can be edited
- Eleven templates, plus "Save template" for your own styles
- Cover flow and STHEA AI Song have a background that moves and lights up with the music
- Shorts for TikTok: one part of one song, under 2 minutes. The first song is used
  unless another is chosen in the Short tab
- Cover (thumbnail) maker: the design, a moment of the video or a picture from your computer,
  with your own text; JPG, PNG or WebP at 0.5x to 4x (3x is 3840 × 2160 for YouTube)
- Layers you add have Transform (scale, position, rotate, align) and blend modes
- Motion: ten moods with one click, twelve kinds of floating lights (petals, hearts, leaves, notes…) with wind
  and colour, and a background that moves slowly or jumps on the bass
- A style for all songs or one song, with Use for all to give every song the same one
- Hustle: a still artist in front of a background. Photo > Cutout takes a PNG of the artist with a
  transparent background, or cuts the artist out of an ordinary photo, in the browser; without one
  the background is shown alone. The CTA button turns through four faces at the start of every song
  and at the end. A pink flash and dark mood, ghost shapes, lightning and a tape look are off until
  you switch them on in Background mood
- Hustle: overlay videos from your computer (lightning, embers, rain) on a black or green background,
  up to four, all the time, every few seconds or at the start of every song
- Focus List: ready texts to pick from a list for each row of the Headline, or type your own
- Undo and Redo (Ctrl+Z, Ctrl+Shift+Z) for the style and the words as well as the songs, 100 steps for each template
- Shortcuts to each section of the settings, and one button that folds them all
- Full screen preview and a Details window
- Hide the side panels and the timeline for a bigger preview: tabs at the edges, or Ctrl+\ for all
- Glass, solid or no list background; bars, wave or dots; any colour; two Khmer fonts
- An export can go on in the background while you work on other projects; a card says when it is done
- A 12-second test clip before a long export
- YouTube chapters to copy after a full export, and tags within YouTube's 500 characters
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

| To change                              | Open                            |
| -------------------------------------- | ------------------------------- |
| Template list, colours, starting text  | `src/video/themes.ts`           |
| How a template looks                   | `src/video/templates/`          |
| Times, colours and CTA words of Hustle | `src/video/templates/Hustle.ts` |
| Drawing of every frame                 | `src/video/renderer.ts`         |
| Making the MP4                         | `src/video/exporter.ts`         |
| Measuring songs for the spectrum       | `src/video/audio.ts`            |
| Thumbnail designs and series colours   | `src/video/thumbnail.ts`        |
| Length limits of a short               | `src/utils/short.ts`            |
| What the browser remembers             | `src/utils/storage.ts`          |
| Demo picture and music (placeholders)  | `public/demo/`                  |

Use songs and photos you have the right to publish. Font licenses are in
`public/fonts/licenses/`.
