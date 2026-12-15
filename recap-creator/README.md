# yourrecap - codewithshalvin

Upload 2–15 photos. Each photo shrinks into the next. Download the result as an H.264 video.
Everything runs in the browser; photos are never uploaded anywhere.

## Features
- **Photos tab:** upload, reorder, replace, remove. Select a photo to zoom and reposition it (sliders, or drag it in the preview).
- **Text tab:** add several text layers. Pick font, size, color, bold/italic, optional box behind the text, and when it shows. Drag text in the preview to move it.
- **Frame tab:** fill the frame or show the whole photo, set the frame color, and change the size of the shrunken photo.
- **Frame size** buttons under the preview: Horizontal 4:3, Vertical 3:4, Square 1:1, Story 9:16, Wide 16:9.

## Run it
Option A (quickest): open `index.html` in Chrome or Edge.
Option B (recommended): serve the folder, then open the address it prints.

    python -m http.server 8000   # on Mac/Linux use python3
    # open http://localhost:8000

## Put it online
Upload the whole folder to any static host (Netlify, Vercel, GitHub Pages, Cloudflare Pages).
It must be served over HTTPS, because video encoding (WebCodecs) needs a secure page.

## Change it
Everything you would want to adjust is in the `CONFIG` block at the top of `app.js`:
title, tagline, output sizes, frame rate, bitrate, photo limits, how small the shrunken
photo gets (`insetScale`), and timing. Colors and fonts are the variables at the top of `styles.css`.
`fileExt` can be set to `'mov'` if you want the download named `.mov`.

## Browser support
Chrome and Edge 94+, Safari 16.4+. Firefox does not yet support the video encoder this uses.

## Files
- `index.html`, `styles.css`, `app.js` – the app
- `vendor/mp4-muxer.js` – MIT-licensed library that writes the video file
