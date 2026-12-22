import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Bookmark, Ellipsis, Heart, Link as LinkIcon, MessageCircle, Pencil, Trash2 } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { api, asset, invalidate, useAuth, useList } from './api'
import { Avatar, Dialog, Stream, Time, showError, useRequireUser } from './ui'
import { useImage } from './media'
import { preview } from './images'
import type { Post, User } from './types'

export function Composer({ user, done }: { user: User; done?: () => void }) {
  const [content, setContent] = useState('')
  const image = useImage()
  const publish = useMutation({
    mutationFn: async () =>
      api<Post>('/posts', 'POST', { content: content.trim(), mediaId: await image.upload() }),
    onSuccess: (post) => {
      setContent('')
      image.clear()
      void invalidate('posts', 'profile')
      toast.success('Posted', {
        action: { label: 'View', onClick: () => navigate('/posts/' + post.id) },
      })
      done?.()
    },
    onError: showError,
  })
  const navigate = useNavigate()
  return (
    <form
      className="composer flex items-start gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        publish.mutate()
      }}
    >
      <Avatar user={user} />
      <div className="flex-1 min-w-0">
        <textarea
          className="bare"
          rows={done ? 4 : 1}
          autoFocus={Boolean(done)}
          aria-label="New post"
          placeholder="What’s on your mind?"
          maxLength={500}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          disabled={publish.isPending}
        />
        {image.attachment(publish.isPending)}
        <div className="flex items-center gap-3 -ml-2">
          {image.picker(publish.isPending)}
          {content.length > 400 && <small className="meta">{500 - content.length} left</small>}
          <button
            className="primary ml-auto"
            disabled={publish.isPending || (!content.trim() && !image.preview)}
          >
            {publish.isPending ? 'Posting…' : 'Post'}
          </button>
        </div>
      </div>
    </form>
  )
}

function useEdge(post: Post, kind: 'like' | 'bookmark') {
  const requireUser = useRequireUser()
  const previous = kind === 'like' ? post.likedByMe : post.bookmarkedByMe
  const action = useMutation({
    mutationFn: (active: boolean) => api('/posts/' + post.id + '/' + kind, active ? 'PUT' : 'DELETE'),
    onError: showError,
    onSuccess: () => invalidate('posts', 'post'),
  })
  // Pending intent overlays the last confirmed state. Failure removes just this
  // overlay, preserving any independent changes to the post while we waited.
  const active = action.isPending ? action.variables : previous
  return { active, disabled: action.isPending, click: () => requireUser() && action.mutate(!previous) }
}

export function PostCard({
  post,
  detail = false,
  priority = detail,
}: {
  post: Post
  detail?: boolean
  priority?: boolean
}) {
  const auth = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = useState<'menu' | 'edit' | 'delete' | 'photo'>()
  const [draft, setDraft] = useState(post.content)
  const like = useEdge(post, 'like')
  const bookmark = useEdge(post, 'bookmark')
  const path = '/posts/' + post.id
  const close = () => setMode(undefined)
  const save = useMutation({
    mutationFn: (remove: boolean) =>
      remove ? api(path, 'DELETE') : api(path, 'PATCH', { content: draft.trim() }),
    onSuccess: (_, remove) => {
      close()
      if (remove && detail) navigate('/', { replace: true })
      void invalidate('posts', 'profile', ...(remove ? [] : ['post']))
      toast.success(remove ? 'Post deleted' : 'Changes saved')
    },
    onError: showError,
  })
  async function copy() {
    try {
      await navigator.clipboard.writeText(new URL(path, location.origin).href)
      toast.success('Link copied')
    } catch {
      toast.error('Clipboard unavailable. Open the post to copy its address.')
    }
  }
  const { author, imageUrl, content } = post
  const photo = imageUrl ? preview(imageUrl) : undefined
  const count = post.likeCount + Number(like.active) - Number(post.likedByMe)
  return (
    <article className="post">
      <div className="flex gap-3 items-center">
        <Link className="identity flex items-center gap-3 min-w-0" to={'/users/' + author.id}>
          <Avatar user={author} />
          <span className="min-w-0">
            <strong className="block truncate">{author.displayName}</strong>
            <span className="block meta truncate">@{author.username}</span>
          </span>
        </Link>
        <Link className="ml-auto hover:underline" to={path} aria-label="Open post">
          <Time at={post.createdAt} />
        </Link>
        {auth?.user.id === author.id && (
          <button className="icon -mr-2" aria-label="Post options" onClick={() => setMode('menu')}>
            <Ellipsis />
          </button>
        )}
      </div>
      {content && (
        <Link to={path} className="copy block">
          {content}
        </Link>
      )}
      {imageUrl && (
        <button className="photo" aria-label="Enlarge image" onClick={() => setMode('photo')}>
          <img
            src={photo?.src ?? asset(imageUrl)}
            width={photo?.width}
            height={photo?.height}
            style={photo ? undefined : { aspectRatio: 'auto 16 / 9' }}
            loading={priority ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : 'auto'}
            alt={'Photo by ' + author.displayName}
          />
        </button>
      )}
      <div className="tools flex items-center gap-4 -mx-2">
        <button
          className="reaction heart"
          aria-label={like.active ? 'Unlike' : 'Like'}
          aria-pressed={like.active}
          disabled={like.disabled}
          onClick={like.click}
        >
          <Heart fill={like.active ? 'currentColor' : 'none'} />
          {count}
        </button>
        <Link
          className="reaction"
          to={path + '#comments'}
          aria-label={'Comments (' + post.commentCount + ')'}
        >
          <MessageCircle />
          {post.commentCount}
        </Link>
        <button className="icon" onClick={copy} aria-label="Copy link" title="Copy link">
          <LinkIcon />
        </button>
        <button
          className="icon ml-auto"
          aria-label={bookmark.active ? 'Remove bookmark' : 'Bookmark'}
          aria-pressed={bookmark.active}
          disabled={bookmark.disabled}
          onClick={bookmark.click}
        >
          <Bookmark fill={bookmark.active ? 'currentColor' : 'none'} />
        </button>
      </div>
      {mode === 'photo' && imageUrl && (
        <Dialog title={author.displayName} close={close}>
          <img className="zoom" src={asset(imageUrl)} alt={'Photo by ' + author.displayName} />
        </Dialog>
      )}
      {mode === 'menu' && (
        <Dialog title="Post options" close={close}>
          <button
            className="menu-row"
            onClick={() => {
              setDraft(content)
              setMode('edit')
            }}
          >
            <Pencil /> Edit post
          </button>
          <button className="menu-row danger" onClick={() => setMode('delete')}>
            <Trash2 /> Delete post
          </button>
        </Dialog>
      )}
      {mode === 'edit' && (
        <Dialog title="Edit post" close={close}>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              save.mutate(false)
            }}
          >
            <textarea
              aria-label="Edit post"
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={5}
              maxLength={500}
            />
            <button className="primary mt-3" disabled={save.isPending || (!imageUrl && !draft.trim())}>
              Save changes
            </button>
          </form>
        </Dialog>
      )}
      {mode === 'delete' && (
        <Dialog title="Delete post?" close={close}>
          <p>All comments on this post will also be deleted.</p>
          <div className="flex gap-3 justify-end mt-5">
            <button className="secondary" onClick={close}>
              Cancel
            </button>
            <button
              className="primary destructive"
              disabled={save.isPending}
              onClick={() => save.mutate(true)}
            >
              Delete
            </button>
          </div>
        </Dialog>
      )}
    </article>
  )
}

export function Posts({ path, empty }: { path: string; empty: string }) {
  const query = useList<Post>('posts', path)
  const firstPhoto = query.data?.pages[0]?.items.find((post) => post.imageUrl)
  return (
    <Stream query={query} empty={empty}>
      {(post) => <PostCard key={post.id} post={post} priority={post === firstPhoto} />}
    </Stream>
  )
}
