import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { Bell, Bookmark, House, Mail, Moon, Plus, Search, Settings2, Sun, UserRound } from 'lucide-react'
import { Toaster } from 'sonner'
import { prefetchHome, refresh, useAuth, useList } from './api'
import { thumbnail } from './images'
import { Avatar, Brand, Dialog, Empty, Failure, Heading, Identity, Skeleton } from './ui'
import { DemoPreview } from './DemoPreview'
import { waitForDemo } from './demoReady'
import { AuthPage } from './AuthPage'
import { Composer, Posts } from './Posts'
import { Connections, PersonRow, ProfilePage, SearchBox, SearchPage } from './People'
import { Thread } from './Thread'
import { ChatRoute, Inbox, Notifications, useLive } from './Inbox'
import { Settings } from './Settings'
import type { Person, Post } from './types'

const splitDemo = import.meta.env.VITE_SPLIT_DEMO === '1'

function Discover() {
  const { pathname } = useLocation()
  const auth = useAuth()
  const [visible, setVisible] = useState(() => window.matchMedia('(min-width: 1021px)').matches)
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1021px)')
    const sync = () => setVisible(media.matches)
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])
  const users = useList<Person>('people', '/users', visible)
  const posts = useList<Post>('posts', '/posts', visible)
  if (!visible) return null
  const photos = posts.data?.pages[0]?.items.filter((post) => post.imageUrl).slice(0, 6)
  const people = users.data?.pages[0]?.items
    .filter((user) => user.id !== auth?.user.id && !user.followedByMe)
    .slice(0, 4)
  return (
    <aside className="discover">
      {pathname !== '/search' && <SearchBox key={pathname} />}
      {users.isPending ? (
        <Skeleton />
      ) : users.isError ? (
        <Failure error={users.error} retry={users.refetch} />
      ) : people?.length ? (
        <section>
          <div className="flex justify-between items-center gap-2 mb-3">
            <h2>Who to follow</h2>
            <Link className="link text-sm" to="/search?tab=people">
              See all
            </Link>
          </div>
          {people.map((person) => (
            <PersonRow key={person.id} person={person} />
          ))}
        </section>
      ) : null}
      {photos?.length ? (
        <section className="photos">
          <h2 className="mb-4">Recent photos</h2>
          <div className="grid grid-cols-3 gap-1.5">
            {photos.map((post) => (
              <Link to={'/posts/' + post.id} key={post.id}>
                <img
                  loading="lazy"
                  src={thumbnail(post.imageUrl!)}
                  alt={'Post by ' + post.author.displayName}
                />
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </aside>
  )
}

function Home({ following = false }: { following?: boolean }) {
  const auth = useAuth()
  return (
    <>
      <header className="home-heading heading flex items-center justify-between">
        <h1>Home</h1>
        <nav className="tabs" aria-label="Feed">
          <NavLink end to="/">
            Global
          </NavLink>
          <NavLink to="/following">Following</NavLink>
        </nav>
      </header>
      {auth && !following && <Composer user={auth.user} />}
      <Posts
        path={following ? '/posts?feed=following' : '/posts'}
        empty={
          following
            ? 'Follow people to see their posts here.'
            : 'No posts yet. Be the first to share something.'
        }
      />
    </>
  )
}

function Protected({ children }: { children: ReactNode }) {
  const auth = useAuth()
  const { pathname, search } = useLocation()
  return auth ? children : <Navigate replace to="/login" state={{ to: pathname + search }} />
}

function Layout({ theme }: { theme: ReactNode }) {
  const auth = useAuth()
  const [composing, setComposing] = useState(false)
  const unread = useLive()
  const { pathname } = useLocation()
  const links = [
    { to: '/', label: 'Home', icon: House },
    { to: '/search', label: 'Search', icon: Search },
    { to: '/notifications', label: 'Notifications', icon: Bell, count: unread?.notifications },
    { to: '/messages', label: 'Messages', icon: Mail, count: unread?.messages },
    { to: '/bookmarks', label: 'Bookmarks', icon: Bookmark },
    ...(auth ? [{ to: '/users/' + auth.user.id, label: 'Profile', icon: UserRound }] : []),
  ]
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return (
    <div className="shell">
      <div className="sidebar">
        <header className="masthead flex items-center justify-between">
          <Brand />
          {theme}
          {auth ? (
            <>
              <Link className="icon mobile" aria-label="Settings" to="/settings">
                <Settings2 />
              </Link>
              <Link className="mobile" aria-label="My profile" to={'/users/' + auth.user.id}>
                <Avatar user={auth.user} size={34} />
              </Link>
            </>
          ) : (
            <Link className="primary mobile" to="/login">
              Sign in
            </Link>
          )}
        </header>
        <nav aria-label="Main" className="main-nav">
          {links.map(({ to, label, icon: Icon, count }) => (
            <NavLink
              key={to}
              to={to}
              aria-label={label + (count ? ' (' + count + ' unread)' : '')}
              title={label}
            >
              <span className="relative">
                <Icon />
                {count ? <span className="badge">{count > 99 ? '99+' : count}</span> : null}
              </span>
              <span className="nav-label">{label}</span>
            </NavLink>
          ))}
          {auth && (
            <button className="primary create" aria-label="New post" onClick={() => setComposing(true)}>
              <Plus size={22} />
              <span className="nav-label">New post</span>
            </button>
          )}
        </nav>
        {!auth && (
          <div className="guest-actions">
            <Link className="primary" to="/register">
              Create account
            </Link>
            <Link className="secondary" to="/login">
              Sign in
            </Link>
          </div>
        )}
        {auth && (
          <div className="account flex gap-2 items-center justify-between">
            <Identity user={auth.user} />
            <Link aria-label="Settings" title="Settings" className="icon" to="/settings">
              <Settings2 />
            </Link>
          </div>
        )}
      </div>
      <main className="main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route
            path="/following"
            element={
              <Protected>
                <Home following />
              </Protected>
            }
          />
          <Route
            path="/bookmarks"
            element={
              <Protected>
                <Heading>Bookmarks</Heading>
                <Posts path="/bookmarks" empty="Bookmark a post to find it here." />
              </Protected>
            }
          />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/posts/:id" element={<Thread />} />
          <Route path="/users/:id" element={<ProfilePage />} />
          <Route path="/users/:id/followers" element={<Connections kind="followers" />} />
          <Route path="/users/:id/following" element={<Connections kind="following" />} />
          <Route
            path="/notifications"
            element={
              <Protected>
                <Notifications />
              </Protected>
            }
          />
          <Route
            path="/messages"
            element={
              <Protected>
                <Inbox />
              </Protected>
            }
          />
          <Route
            path="/messages/:id"
            element={
              <Protected>
                <ChatRoute />
              </Protected>
            }
          />
          <Route
            path="/settings"
            element={
              <Protected>
                <Settings />
              </Protected>
            }
          />
          <Route
            path="*"
            element={
              <Empty>
                Page not found.{' '}
                <Link className="link" to="/">
                  Go home
                </Link>
              </Empty>
            }
          />
        </Routes>
      </main>
      <Discover />
      {auth && composing && (
        <Dialog title="New post" close={() => setComposing(false)}>
          <Composer user={auth.user} done={() => setComposing(false)} />
        </Dialog>
      )}
    </div>
  )
}

export function App() {
  const [mode, setMode] = useState<'dark' | 'light'>(() =>
    localStorage.getItem('fl-theme') === 'dark' ? 'dark' : 'light',
  )
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<Error>()
  const auth = useAuth()
  const dark = mode === 'dark'
  useEffect(() => {
    document.documentElement.dataset.theme = mode
    localStorage.setItem('fl-theme', mode)
  }, [mode])
  useEffect(() => {
    const controller = new AbortController()
    async function start() {
      if (splitDemo) await waitForDemo(controller.signal)
      controller.signal.throwIfAborted()
      const feed = prefetchHome()
      await refresh()
      if (splitDemo) await feed
      if (!controller.signal.aborted) setReady(true)
    }
    start().catch((cause) => {
      if (!controller.signal.aborted) setError(cause)
    })
    return () => controller.abort()
  }, [])
  const retry = () => location.reload()
  if (!splitDemo && error) return <Failure error={error} retry={retry} />
  if (!splitDemo && !ready)
    return (
      <div className="max-w-lg mx-auto">
        <Skeleton />
      </div>
    )
  const theme = (
    <button
      className="icon theme"
      aria-label={dark ? 'Light mode' : 'Dark mode'}
      title={dark ? 'Light mode' : 'Dark mode'}
      onClick={() => setMode(dark ? 'light' : 'dark')}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  )
  return (
    <>
      {splitDemo && (
        <aside className="demo-notice">
          <strong>Public demo</strong> · <Link to="/login">Sign in</Link> with <b>demo</b> /{' '}
          <b>SocialDemo27</b> · Use sample data only. Everything resets on restart.
        </aside>
      )}
      <Routes>
        <Route path="/login" element={<AuthPage key="login" connecting={!ready} failed={!!error} />} />
        <Route
          path="/register"
          element={<AuthPage key="register" signup connecting={!ready} failed={!!error} />}
        />
        <Route
          path="/*"
          element={
            splitDemo && !ready ? (
              <DemoPreview failed={!!error} retry={retry} />
            ) : (
              <Layout key={auth?.user.id ?? 'guest'} theme={theme} />
            )
          }
        />
      </Routes>
      <Toaster position="top-center" theme={mode} />
    </>
  )
}
