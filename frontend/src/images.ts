import { asset } from './api'

// Only the disposable demo builds a manifest. Uploaded media and zoom views use the API as usual.
interface Preview {
  src: string
  width: number
  height: number
  thumb?: string
}

const previews: Record<string, Preview> =
  import.meta.env.VITE_DEMO_IMAGES === '1'
    ? JSON.parse(document.getElementById('demo-images')?.textContent || '{}')
    : {}

export function preview(url: string) {
  return previews[url]
}

export function thumbnail(url: string) {
  return preview(url)?.thumb ?? asset(url.replace(/^(\/api\/v1\/media\/[^/]+)\/image$/, '$1/thumbnail'))
}
