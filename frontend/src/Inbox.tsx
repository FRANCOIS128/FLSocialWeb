import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { CheckCheck, Send, SquarePen } from 'lucide-react'
import { api, invalidate, useAuth, useList } from './api'
import { Avatar, Empty, Failure, Heading, Identity, Skeleton, Stream, Time, showError } from './ui'
import type { Conversation, Message, Notice, Unread } from './types'

export function useLive() {
  const token = useAuth()?.accessToken
  const unread = useQuery({
    queryKey: ['unread'],
    queryFn: () => api<Unread>('/unread'),
    enabled: Boolean(token),
    refetchInterval: 60_000,
  })
  useEffect(() => {
    if (!token) return
    let closed = false
    let disconnect: (() => void) | undefined
    import('./live')
      .then(({ connectLive }) => {
        if (!closed) disconnect = connectLive(token)
      })
      .catch(() => {
        if (!closed) showError(new Error('Live updates are unavailable. Refresh to reconnect.'))
      })
    return () => {
      closed = true
      disconnect?.()
    }
  }, [token])
  return unread.data
}

const verbs = { LIKE: 'liked your post', FOLLOW: 'followed you', COMMENT: 'left a comment' }

export function Notifications() {
  const query = useList<Notice>('notifications', '/notifications')
  const mark = useMutation({
    mutationFn: (id: string) => api('/notifications/' + (id ? id + '/' : '') + 'read', 'PUT'),
    onSuccess: () => invalidate('notifications', 'unread'),
    onError: showError,
  })
  return (
    <>
      <Heading
        action={
          <button
            className="link flex items-center gap-2"
            disabled={mark.isPending}
            onClick={() => mark.mutate('')}
          >
            <CheckCheck size={18} />
            Mark all as read
          </button>
        }
      >
        Notifications
      </Heading>
      <Stream query={query} empty="Likes, comments and new followers will show up here.">
        {(notice) => (
          <Link
            className={'notice ' + (!notice.readAt ? 'unread' : '')}
            key={notice.id}
            onClick={() => {
              if (!notice.readAt) mark.mutate(notice.id)
            }}
            to={notice.postId ? '/posts/' + notice.postId : '/users/' + notice.actor.id}
          >
            <Avatar user={notice.actor} />
            <span className="flex-1">
              <strong>{notice.actor.displayName}</strong> {verbs[notice.type]}.
            </span>
            <Time at={notice.createdAt} />
            {!notice.readAt && <span className="dot" aria-label="Unread" />}
          </Link>
        )}
      </Stream>
    </>
  )
}

export function Inbox() {
  const query = useList<Conversation>('conversations', '/conversations')
  return (
    <>
      <Heading
        action={
          <Link className="icon accent" to="/search?tab=people" aria-label="Find someone to message">
            <SquarePen />
          </Link>
        }
      >
        Messages
      </Heading>
      <Stream
        query={query}
        empty={
          <Link className="link" to="/search?tab=people">
            Find someone to message
          </Link>
        }
      >
        {(conversation) => (
          <Link
            key={conversation.id}
            to={'/messages/' + conversation.id}
            className={'notice ' + (conversation.unreadCount ? 'unread' : '')}
          >
            <Avatar user={conversation.peer} />
            <span className="flex-1 min-w-0">
              <strong className="block truncate">{conversation.peer.displayName}</strong>
              <span className="muted block truncate">
                {conversation.lastMessage?.content ?? 'Start a conversation'}
              </span>
            </span>
            <Time at={conversation.updatedAt} />
            {conversation.unreadCount > 0 && <span className="badge">{conversation.unreadCount}</span>}
          </Link>
        )}
      </Stream>
    </>
  )
}

function Chat({ conversation }: { conversation: Conversation }) {
  const { id, peer } = conversation
  const userId = useAuth()?.user.id
  const [draft, setDraft] = useState('')
  const [clientId, setClientId] = useState(() => crypto.randomUUID())
  const path = '/conversations/' + id
  const history = useList<Message>('messages', path + '/messages')
  const messages = history.data?.pages.flatMap((page) => page.items) ?? []
  const newest = messages[0]?.id
  const throughId = messages.find((item) => item.senderId !== userId)?.id
  const bottom = useRef<HTMLDivElement>(null)
  const send = useMutation({
    mutationFn: () => api(path + '/messages', 'POST', { clientId, content: draft.trim() }),
    onError: showError,
    onSuccess: () => {
      setDraft('')
      setClientId(crypto.randomUUID())
      return invalidate('messages', 'conversations')
    },
  })

  useLayoutEffect(() => {
    if (newest) bottom.current?.scrollIntoView({ block: 'end' })
  }, [newest])

  useEffect(() => {
    if (!throughId) return
    function mark() {
      if (document.visibilityState !== 'visible') return
      api(path + '/read', 'PUT', { throughId })
        .then(() => invalidate('unread', 'conversations'))
        .catch(showError)
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [path, throughId])

  return (
    <div className="chat">
      <Heading back>
        <Identity user={peer} />
      </Heading>
      <div className="history pad">
        {history.isPending && <Skeleton />}
        {history.isError && <Failure error={history.error} retry={history.refetch} />}
        {history.hasNextPage && (
          <button
            className="link block mx-auto my-4"
            disabled={history.isFetchingNextPage}
            onClick={() => void history.fetchNextPage()}
          >
            Earlier messages
          </button>
        )}
        {history.isSuccess && !messages.length && <Empty>Send a message to {peer.displayName}.</Empty>}
        {messages.reverse().map((message) => (
          <div
            key={message.id}
            className={'bubble ' + (message.senderId === userId ? 'sent' : 'received')}
          >
            <p>{message.content}</p>
            <Time at={message.createdAt} />
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <form
        className="pad py-4 flex gap-3 items-center"
        onSubmit={(event) => {
          event.preventDefault()
          if (!send.isPending && draft.trim()) send.mutate()
        }}
      >
        <textarea
          className="flex-1"
          rows={1}
          placeholder="Message…"
          aria-label="Message"
          maxLength={2000}
          value={draft}
          readOnly={send.isPending}
          onChange={(event) => {
            if (send.isError) setClientId(crypto.randomUUID())
            setDraft(event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <button className="primary" disabled={!draft.trim() || send.isPending} aria-label="Send message">
          <Send size={18} />
        </button>
      </form>
    </div>
  )
}

export function ChatRoute() {
  const { id } = useParams()
  const query = useQuery({
    queryKey: ['conversation', id],
    queryFn: () => api<Conversation>('/conversations/' + id),
  })
  if (query.isPending) return <Skeleton />
  if (query.isError) return <Failure error={query.error} retry={query.refetch} />
  return <Chat key={id} conversation={query.data} />
}
