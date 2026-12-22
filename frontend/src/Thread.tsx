import { useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useLocation, useParams } from 'react-router-dom'
import { X } from 'lucide-react'
import { api, invalidate, useAuth, useList } from './api'
import { Avatar, Dialog, Failure, Heading, Skeleton, Stream, Time, showError } from './ui'
import { PostCard } from './Posts'
import type { Comment, Post } from './types'

function Comments({ postId }: { postId: string }) {
  const auth = useAuth()
  const { hash } = useLocation()
  const field = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')
  const [reply, setReply] = useState<Comment>()
  const [remove, setRemove] = useState<Comment>()
  const [edit, setEdit] = useState<Comment>()
  const path = '/posts/' + postId + '/comments'
  const comments = useList<Comment>('comments', path)
  const byId = new Map(
    comments.data?.pages.flatMap((page) => page.items.map((item) => [item.id, item] as const)),
  )
  const send = useMutation({
    mutationFn: () => api(path, 'POST', { content: text.trim(), parentId: reply?.id }),
    onSuccess: () => {
      setText('')
      setReply(undefined)
      return invalidate('comments', 'post', 'posts')
    },
    onError: showError,
  })
  const update = useMutation({
    mutationFn: (comment: Comment) =>
      remove
        ? api('/comments/' + comment.id, 'DELETE')
        : api('/comments/' + comment.id, 'PATCH', { content: comment.content.trim() }),
    onSuccess: (_, comment) => {
      setEdit(undefined)
      setRemove(undefined)
      if (reply?.id === comment.id) setReply(undefined)
      return invalidate('comments', 'post', 'posts')
    },
    onError: showError,
  })
  return (
    <section id="comments">
      <h2 className="pad pt-5">Comments</h2>
      {auth ? (
        <form
          className="pad py-4 line"
          onSubmit={(e) => {
            e.preventDefault()
            send.mutate()
          }}
        >
          {reply && (
            <div className="flex items-center muted justify-between">
              Replying to @{reply.author.username}
              <button
                type="button"
                aria-label="Cancel reply"
                className="icon"
                onClick={() => setReply(undefined)}
              >
                <X size={18} />
              </button>
            </div>
          )}
          <div className="flex gap-3 items-center">
            <textarea
              className="flex-1"
              ref={field}
              autoFocus={hash === '#comments'}
              rows={1}
              maxLength={500}
              placeholder="Add a comment…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={send.isPending}
            />
            <button className="primary" disabled={!text.trim() || send.isPending}>
              Send
            </button>
          </div>
        </form>
      ) : (
        <Link to="/login" state={{ to: '/posts/' + postId }} className="pad py-4 block link">
          Sign in to comment
        </Link>
      )}
      <Stream query={comments} empty="No comments yet.">
        {(comment) => {
          const { author, id, parentId } = comment
          const parent = parentId ? byId.get(parentId) : null
          return (
            <article className="pad py-4 line flex gap-3" key={id} id={'reply-' + id}>
              <Avatar user={author} size={38} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Link className="truncate font-bold hover:underline" to={'/users/' + author.id}>
                    {author.displayName}
                  </Link>
                  <Time at={comment.createdAt} />
                </div>
                {parentId &&
                  (parent ? (
                    <a className="quote truncate" href={'#reply-' + parentId}>
                      @{parent.author.username} · {parent.content}
                    </a>
                  ) : (
                    <span className="meta">In reply to an earlier comment</span>
                  ))}
                <p className="whitespace-pre-wrap my-1">{comment.content}</p>
                {auth && (
                  <div className="flex gap-4 mt-2 text-sm">
                    <button
                      className="link"
                      onClick={() => {
                        setReply(comment)
                        field.current?.focus()
                      }}
                    >
                      Reply
                    </button>
                    {auth.user.id === author.id && (
                      <>
                        <button className="muted" onClick={() => setEdit(comment)}>
                          Edit
                        </button>
                        <button className="danger" onClick={() => setRemove(comment)}>
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </article>
          )
        }}
      </Stream>
      {remove && (
        <Dialog title="Delete comment?" close={() => setRemove(undefined)}>
          <p>{remove.content}</p>
          <button
            className="primary destructive mt-4"
            disabled={update.isPending}
            onClick={() => update.mutate(remove)}
          >
            Delete
          </button>
        </Dialog>
      )}
      {edit && (
        <Dialog title="Edit comment" close={() => setEdit(undefined)}>
          <textarea
            aria-label="Edit comment"
            autoFocus
            rows={3}
            value={edit.content}
            onChange={(e) => setEdit({ ...edit, content: e.target.value })}
            maxLength={500}
          />
          <button
            className="primary mt-3"
            disabled={!edit.content.trim() || update.isPending}
            onClick={() => update.mutate(edit)}
          >
            Save changes
          </button>
        </Dialog>
      )}
    </section>
  )
}

export function Thread() {
  const { id } = useParams()
  const query = useQuery({ queryKey: ['post', id], queryFn: () => api<Post>('/posts/' + id) })
  return (
    <>
      <Heading back>Post</Heading>
      {query.isPending ? (
        <Skeleton />
      ) : query.isError ? (
        <Failure error={query.error} retry={query.refetch} />
      ) : (
        <>
          <PostCard key={id} post={query.data} detail />
          <Comments key={'comments-' + id} postId={query.data.id} />
        </>
      )}
    </>
  )
}
