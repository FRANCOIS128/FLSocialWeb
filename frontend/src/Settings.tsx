import { useMutation } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { toast } from 'sonner'
import { api, invalidate, logout, useAuth, useList } from './api'
import { Heading, Identity, Stream, showError } from './ui'
import type { Session } from './types'

export function Settings() {
  const navigate = useNavigate()
  const auth = useAuth()
  const sessions = useList<Session>('sessions', '/auth/sessions')
  const revoke = useMutation({
    mutationFn: (id: string) => api('/auth/sessions/' + id, 'DELETE'),
    onSuccess: () => {
      toast.success('Session revoked')
      return invalidate('sessions')
    },
    onError: showError,
  })
  const signOut = useMutation({
    mutationFn: logout,
    onSuccess: () => navigate('/', { replace: true }),
    onError: showError,
  })
  return (
    <>
      <Heading>Settings</Heading>
      <div className="pad py-6 flex items-center justify-between line gap-3">
        {auth && <Identity user={auth.user} />}
        <button
          className="secondary danger"
          disabled={signOut.isPending}
          onClick={() => signOut.mutate()}
        >
          <LogOut size={17} />
          Sign out
        </button>
      </div>
      <h2 className="pad pt-5">Active sessions</h2>
      <Stream query={sessions} empty="No sessions found.">
        {(session) => (
          <div key={session.id} className="flex gap-3 justify-between items-center pad py-4 line">
            <div>
              <strong>{session.current ? 'This device' : 'Other session'}</strong>
              <p className="muted text-sm mt-1">
                Signed in {new Date(session.createdAt).toLocaleString()}
              </p>
              <p className="muted text-sm">Expires {new Date(session.expiresAt).toLocaleString()}</p>
            </div>
            {!session.current && (
              <button
                className="secondary"
                disabled={revoke.isPending}
                onClick={() => revoke.mutate(session.id)}
              >
                Revoke
              </button>
            )}
          </div>
        )}
      </Stream>
    </>
  )
}
