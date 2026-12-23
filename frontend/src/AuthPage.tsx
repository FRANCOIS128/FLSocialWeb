import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from './validation'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { authenticate, useAuth } from './api'
import { preview } from './images'
import { Brand } from './ui'

export function AuthPage({
  signup = false,
  connecting,
  failed,
}: {
  signup?: boolean
  connecting: boolean
  failed: boolean
}) {
  const auth = useAuth()
  const { state } = useLocation()
  const [error, setError] = useState('')
  const schema = z
    .object({
      username: z
        .string()
        .trim()
        .regex(/^[a-zA-Z0-9_]{3,20}$/, 'Use 3–20 letters, numbers or underscores.'),
      password: z
        .string()
        .min(signup ? 8 : 1, signup ? 'Use at least 8 characters.' : 'Enter your password.')
        .max(64)
        .refine(
          (value) => !signup || new TextEncoder().encode(value).length <= 72,
          'Use at most 72 UTF-8 bytes.',
        ),
      confirm: z.string().optional(),
    })
    .refine((data) => !signup || data.password === data.confirm, {
      path: ['confirm'],
      message: 'Passwords do not match.',
    })
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(schema) })
  const destination = state?.to ?? '/'
  const photo = preview('/images/highline/highline_3.jpeg')
  if (auth) return <Navigate to={destination} replace />
  const submit = handleSubmit(async ({ username, password }) => {
    if (connecting) return
    try {
      await authenticate(signup ? 'register' : 'login', { username, password })
    } catch (error) {
      setError((error as Error).message)
    }
  })
  return (
    <main className="auth-page">
      <div
        className="auth-photo"
        aria-hidden="true"
        style={photo ? { backgroundImage: 'url(' + photo.src + ')' } : undefined}
      />
      <div className="flex items-center justify-center p-6">
        <form className="grid gap-5 w-full max-w-sm" onSubmit={submit} noValidate>
          <Brand />
          <h1 className="mt-5">{signup ? 'Create your account' : 'Welcome back'}</h1>
          <label>
            Username
            <input
              {...register('username')}
              placeholder="Your username"
              autoComplete="username"
              autoCapitalize="none"
            />
            {errors.username && <span role="alert">{errors.username.message}</span>}
          </label>
          <label>
            Password
            <input
              {...register('password')}
              type="password"
              placeholder={signup ? 'At least 8 characters' : 'Your password'}
              autoComplete={signup ? 'new-password' : 'current-password'}
            />
            {errors.password && <span role="alert">{errors.password.message}</span>}
          </label>
          {signup && (
            <label>
              Confirm password
              <input
                {...register('confirm')}
                type="password"
                placeholder="Repeat your password"
                autoComplete="new-password"
              />
              {errors.confirm && <span role="alert">{errors.confirm.message}</span>}
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          {failed ? (
            <p role="alert">
              Couldn’t connect to the demo.{' '}
              <button className="link" type="button" onClick={() => location.reload()}>
                Try again
              </button>
            </p>
          ) : connecting ? (
            <p role="status">Connecting to the demo. You can fill in the form while you wait.</p>
          ) : null}
          <button className="primary" disabled={isSubmitting || connecting}>
            {isSubmitting ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
          </button>
          <p className="muted text-center">
            {signup ? 'Already a member? ' : 'New to FLsocial? '}
            <Link className="link" state={state} replace to={signup ? '/login' : '/register'}>
              {signup ? 'Sign in' : 'Create account'}
            </Link>
          </p>
        </form>
      </div>
    </main>
  )
}
