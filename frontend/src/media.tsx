import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { api } from './api'
import type { Media } from './types'

// Preview locally and only allocate storage when the post or profile is submitted.
export function useImage() {
  const [file, setFile] = useState<File>()
  const [preview, setPreview] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const uploaded = useRef<string>(undefined)
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function clear() {
    uploaded.current = undefined
    setPreview(undefined)
    setFile(undefined)
  }

  function select(event: ChangeEvent<HTMLInputElement>) {
    const item = event.target.files?.[0]
    event.target.value = ''
    if (!item) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(item.type) || item.size > 5 * 1024 * 1024) {
      toast.error('Use a JPEG, PNG or WebP image up to 5 MiB.')
      return
    }
    clear()
    setFile(item)
  }

  async function upload() {
    if (!file) return
    if (uploaded.current) return uploaded.current
    const form = new FormData()
    form.append('file', file)
    let media = await api<Media>('/media', 'POST', form)
    for (let attempt = 0; attempt < 45 && media.status === 'PENDING'; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 750))
      media = await api<Media>('/media/' + media.id)
    }
    if (media.status !== 'READY') throw new Error('Could not process this image. Try another file.')
    uploaded.current = media.id
    return media.id
  }

  function picker(disabled: boolean, label?: string) {
    return (
      <>
        <input
          hidden
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={select}
          aria-label="Choose image"
        />
        <button
          type="button"
          className={label ? 'secondary' : 'icon accent'}
          aria-label={label || 'Attach image'}
          title={label || 'Attach image'}
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          <ImagePlus size={21} />
          {label}
        </button>
      </>
    )
  }

  function attachment(disabled: boolean) {
    return (
      preview && (
        <div className="attachment">
          <img src={preview} alt="Image preview" />
          <button
            type="button"
            aria-label="Remove image"
            className="icon"
            disabled={disabled}
            onClick={clear}
          >
            <X size={18} />
          </button>
        </div>
      )
    )
  }

  return { picker, attachment, upload, clear, preview }
}
