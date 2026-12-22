import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, X } from 'lucide-react'
import { toast } from 'sonner'
import { asset, useAuth } from './api'
import { preview } from './images'
import type { Page, User } from './types'

export function showError(error: unknown) {
  toast.error(error instanceof Error ? error.message : 'Please try again.')
}

export function Brand() {
  return (
    <Link to="/" className="brand flex items-center gap-2" aria-label="FLsocial home">
      <img src="/mark.svg" alt="" width={35} height={35} />
      <span>FLsocial</span>
    </Link>
  )
}

export function Avatar({ user, size = 44 }: { user: User; size?: number }) {
  const [failed, setFailed] = useState<string>()
  return (
    <span className="avatar" style={{ width: size, height: size }}>
      {user.avatar && failed !== user.avatar ? (
        <img
          src={preview(user.avatar)?.src ?? asset(user.avatar)}
          alt=""
          loading="lazy"
          onError={() => setFailed(user.avatar)}
        />
      ) : (
        user.displayName.slice(0, 1).toUpperCase()
      )}
    </span>
  )
}

export function Identity({ user, children }: { user: User; children?: ReactNode }) {
  return (
    <Link to={'/users/' + user.id} className="identity flex items-center gap-3 min-w-0">
      <Avatar user={user} />
      <span className="min-w-0">
        <strong className="block truncate">{user.displayName}</strong>
        <span className="meta block truncate">{children ?? '@' + user.username}</span>
      </span>
    </Link>
  )
}

export function Time({ at }: { at: string }) {
  const date = new Date(at)
  const mins = Math.max(0, Math.floor((Date.now() - date.valueOf()) / 60000))
  const text =
    mins < 1
      ? 'now'
      : mins < 60
        ? mins + 'm'
        : mins < 1440
          ? Math.floor(mins / 60) + 'h'
          : date.toLocaleDateString('en-AU', {
              day: 'numeric',
              month: 'short',
              year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
            })
  return (
    <time className="meta whitespace-nowrap" title={date.toLocaleString()} dateTime={at}>
      {text}
    </time>
  )
}

export function Heading({
  children,
  back,
  action,
}: {
  children: ReactNode
  back?: boolean
  action?: ReactNode
}) {
  const navigate = useNavigate()
  return (
    <header className="heading flex items-center gap-3">
      {back && (
        <button
          className="icon -ml-2"
          aria-label="Back"
          onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/'))}
        >
          <ArrowLeft />
        </button>
      )}
      <h1 className="truncate flex-1">{children}</h1>
      {action}
    </header>
  )
}

export function Dialog({
  title,
  children,
  close,
}: {
  title: string
  children: ReactNode
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(event) => {
        if (event.target === ref.current) close()
      }}
    >
      <div className="panel">
        <div className="flex justify-between items-center gap-3 mb-4">
          <h2 className="truncate">{title}</h2>
          <button type="button" className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}

export function Failure({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div role="alert" className="empty">
      <p>{error.message}</p>
      <button className="secondary mt-3" onClick={() => retry()}>
        Try again
      </button>
    </div>
  )
}

export function Skeleton({ count = 3 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div className="skeleton" key={i}>
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  )
}

interface StreamProps<T> {
  query: UseInfiniteQueryResult<InfiniteData<Page<T>>>
  children: (item: T) => ReactNode
  empty: ReactNode
}

export function Stream<T>({ query, children, empty }: StreamProps<T>) {
  const ref = useRef<HTMLButtonElement>(null)
  const { hasNextPage, isFetching, isError, fetchNextPage } = query
  useEffect(() => {
    if (!ref.current || !hasNextPage || isFetching || isError) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage()
      },
      { rootMargin: '300px' },
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [hasNextPage, isFetching, isError, fetchNextPage])
  if (query.isPending) return <Skeleton />
  if (!query.data) return <Failure error={query.error} retry={query.refetch} />
  const items = query.data.pages.flatMap((page) => page.items)
  return (
    <>
      {items.length ? items.map(children) : <Empty>{empty}</Empty>}
      {query.isError && (
        <Failure
          error={query.error}
          retry={query.isFetchNextPageError ? query.fetchNextPage : query.refetch}
        />
      )}
      {hasNextPage && !isError && (
        <button
          ref={ref}
          className="link mx-auto block my-4"
          onClick={() => void fetchNextPage()}
          disabled={isFetching}
        >
          {isFetching ? 'Loading…' : 'Load more'}
        </button>
      )}
    </>
  )
}

export function useRequireUser() {
  const auth = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  return () => {
    if (auth) return true
    navigate('/login', { state: { to: location.pathname + location.search } })
    return false
  }
}
