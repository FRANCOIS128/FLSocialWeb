import { readFile, readdir, writeFile } from 'node:fs/promises'
import sharp from 'sharp'

// Run once against the built demo. Keep originals for the full-size viewer.
const images = {}
for (const folder of ['profile', 'post', 'highline']) {
  const avatar = folder === 'profile'
  for (const file of (await readdir('public/images/' + folder)).sort()) {
    if (!/^\w+\.(png|jpeg)$/.test(file)) continue
    const url = '/images/' + folder + '/' + file
    const base = url.slice(0, url.lastIndexOf('.'))
    const original = sharp('public' + url).rotate()
    const src = base + (avatar ? '.avatar.webp' : '.feed.webp')
    const size = avatar ? { width: 160, height: 160 } : { width: 960, height: 1200, fit: 'inside' }
    const { width, height } = await original
      .clone()
      .resize({ ...size, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile('public' + src)
    images[url] = { src, width, height }
    if (!avatar) {
      const thumb = base + '.thumb.webp'
      await original.resize(192, 192).webp({ quality: 75 }).toFile('public' + thumb)
      images[url].thumb = thumb
    }
  }
}

// Embed intrinsic sizes so the first layout can reserve space without a manifest request.
const html = await readFile('public/index.html', 'utf8')
const manifest = `<script type="application/json" id="demo-images">${JSON.stringify(images)}</script>`
await writeFile('public/index.html', html.replace('</head>', manifest + '</head>'))
