import { useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { z } from './validation'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import { toast } from 'sonner'
import { api, cache, invalidate, updateUser, useAuth, useList } from './api'
import {
  Avatar,
  Dialog,
  Failure,
  Heading,
  Identity,
  Skeleton,
  Stream,
  showError,
  useRequireUser,
} from './ui'
import { Posts } from './Posts'
import { useImage } from './media'
import type { Conversation, Person, Profile, User } from './types'

export function Follow({ person }: { person: Person }) {
  const requireUser = useRequireUser()
  const follow = useMutation({
    mutationFn: (active: boolean) => api('/users/' + person.id + '/follow', active ? 'PUT' : 'DELETE'),
    onSuccess: () => invalidate('people', 'profile', 'posts'),
    onError: showError,
  })
  const active = follow.isPending ? follow.variables : person.followedByMe
  return (
    <button
      className={active ? 'secondary following' : 'secondary accent'}
      aria-pressed={active}
      onClick={() => requireUser() && follow.mutate(!active)}
      disabled={follow.isPending}
    >
      {active ? 'Following' : 'Follow'}
    </button>
  )
}

export function PersonRow({ person }: { person: Person }) {
  const auth = useAuth()
  return (
    <div className="person flex justify-between gap-3 items-center">
      <Identity user={person} />
      {auth?.user.id !== person.id && <Follow person={person} />}
    </div>
  )
}

export function People({ path }: { path: string }) {
  const people = useList<Person>('people', path)
  return (
    <div className="pad">
      <Stream query={people} empty="No people found.">
        {(person) => <PersonRow person={person} key={person.id} />}
      </Stream>
    </div>
  )
}

export function Connections({ kind }: { kind: 'following' | 'followers' }) {
  const { id } = useParams()
  const path = '/users/' + id
  return (
    <>
      <Heading back>Connections</Heading>
      <nav className="tabs">
        <NavLink to={path + '/followers'}>Followers</NavLink>
        <NavLink to={path + '/following'}>Following</NavLink>
      </nav>
      <People path={path + '/' + kind} />
    </>
  )
}

const profileSchema = z.object({
  displayName: z.string().trim().min(1, 'Enter your name.').max(60),
  bio: z.string().trim().max(300),
})

function EditProfile({ profile, close }: { profile: Profile; close: () => void }) {
  const image = useImage()
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(profileSchema),
    defaultValues: { displayName: profile.displayName, bio: profile.bio ?? '' },
  })
  const save = handleSubmit(async (input) => {
    try {
      const user = await api<User>('/me', 'PATCH', { ...input, avatarMediaId: await image.upload() })
      updateUser(user)
      void cache.invalidateQueries()
      toast.success('Profile updated')
      close()
    } catch (e) {
      showError(e)
    }
  })
  return (
    <Dialog title="Edit profile" close={close}>
      <form className="grid gap-4" onSubmit={save}>
        <div className="flex items-center gap-3">
          <Avatar user={{ ...profile, avatar: image.preview ?? profile.avatar }} size={66} />
          {image.picker(isSubmitting, 'Change photo')}
          {image.preview && (
            <button type="button" className="link" disabled={isSubmitting} onClick={image.clear}>
              Undo
            </button>
          )}
        </div>
        <label>
          Display name
          <input {...register('displayName')} maxLength={60} />
          {errors.displayName && <span role="alert">{errors.displayName.message}</span>}
        </label>
        <label>
          Bio
          <textarea {...register('bio')} rows={4} maxLength={300} />
          {errors.bio && <span role="alert">{errors.bio.message}</span>}
        </label>
        <button className="primary" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Save changes'}
        </button>
      </form>
    </Dialog>
  )
}

function ProfileBody({ profile }: { profile: Profile }) {
  const [editing, setEditing] = useState(false)
  const auth = useAuth()
  const navigate = useNavigate()
  const requireUser = useRequireUser()
  const message = useMutation({
    mutationFn: () => api<Conversation>('/conversations', 'POST', { userId: profile.id }),
    onSuccess: (conversation) => {
      cache.setQueryData(['conversation', conversation.id], conversation)
      void invalidate('conversations')
      navigate('/messages/' + conversation.id)
    },
    onError: showError,
  })
  return (
    <>
      <div className="profile pad py-6 line">
        <div className="flex gap-2 items-center">
          <Avatar user={profile} size={80} />
          <div className="flex flex-wrap gap-2 justify-end ml-auto">
            {auth?.user.id === profile.id ? (
              <button className="secondary" onClick={() => setEditing(true)}>
                Edit profile
              </button>
            ) : (
              <>
                <button
                  className="secondary"
                  disabled={message.isPending}
                  onClick={() => requireUser() && message.mutate()}
                >
                  Message
                </button>
                <Follow person={profile} />
              </>
            )}
          </div>
        </div>
        <h2 className="mt-4">{profile.displayName}</h2>
        <p className="muted">@{profile.username}</p>
        {profile.bio && <p className="mt-3 whitespace-pre-wrap">{profile.bio}</p>}
        <div className="flex flex-wrap gap-x-5 mt-4 muted">
          <span>
            <strong>{profile.postCount}</strong> {profile.postCount === 1 ? 'post' : 'posts'}
          </span>
          <Link to="followers">
            <strong>{profile.followerCount}</strong>{' '}
            {profile.followerCount === 1 ? 'follower' : 'followers'}
          </Link>
          <Link to="following">
            <strong>{profile.followingCount}</strong> following
          </Link>
        </div>
      </div>
      {editing && <EditProfile profile={profile} close={() => setEditing(false)} />}
      <Posts path={'/posts?authorId=' + profile.id} empty="No posts yet." />
    </>
  )
}

export function ProfilePage() {
  const { id } = useParams()
  const query = useQuery({ queryKey: ['profile', id], queryFn: () => api<Profile>('/users/' + id) })
  return (
    <>
      <Heading back>Profile</Heading>
      {query.isPending ? (
        <Skeleton />
      ) : query.isError ? (
        <Failure error={query.error} retry={query.refetch} />
      ) : (
        <ProfileBody key={id} profile={query.data} />
      )}
    </>
  )
}

export function SearchBox({ value = '', people = false }: { value?: string; people?: boolean }) {
  const navigate = useNavigate()
  return (
    <form
      className="search flex items-center gap-2"
      role="search"
      onSubmit={(event) => {
        event.preventDefault()
        const q = String(new FormData(event.currentTarget).get('q')).trim()
        navigate('/search?q=' + encodeURIComponent(q) + (people ? '&tab=people' : ''))
      }}
    >
      <button className="icon" aria-label="Search">
        <Search size={19} />
      </button>
      <input
        name="q"
        type="search"
        maxLength={100}
        placeholder="Search FLsocial"
        aria-label="Search FLsocial"
        defaultValue={value}
      />
    </form>
  )
}

export function SearchPage() {
  const [params] = useSearchParams()
  const q = (params.get('q') ?? '').trim()
  const people = params.get('tab') === 'people'
  const suffix = '?q=' + encodeURIComponent(q)
  return (
    <>
      <Heading>Search</Heading>
      <div className="pad pt-4">
        <SearchBox key={q} value={q} people={people} />
      </div>
      <nav className="tabs">
        <Link className={people ? '' : 'active'} to={suffix}>
          Posts
        </Link>
        <Link className={people ? 'active' : ''} to={suffix + '&tab=people'}>
          People
        </Link>
      </nav>
      {people ? (
        <People path={'/users' + suffix} />
      ) : (
        <Posts path={'/posts' + suffix} empty="No posts match this search." />
      )}
    </>
  )
}
