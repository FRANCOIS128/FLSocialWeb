import { it, expect } from 'vitest'
import { older, page, parsePage } from '../src/http.js'
import { registration } from '../src/auth.js'
import { newPost } from '../src/social/posts.js'

it('keeps ties stable without depending on the continued existence of the cursor row', () => {
  const createdAt = new Date('2026-01-01T12:20:10.008Z')
  const rows = ['c', 'b', 'a'].map((id) => ({ id, createdAt }))
  const { items, nextCursor } = page(rows, 2)
  expect(items).toEqual(rows.slice(0, 2))
  const { before } = parsePage({ cursor: nextCursor })
  expect(before).toEqual(rows[1])
  expect(older(before).OR).toEqual([{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: 'b' } }])
  expect(page(rows, 3).nextCursor).toBeNull()
})
it('rejects malformed pagination and ambiguous credentials', () => {
  for (const input of [
    { limit: 51 },
    { limit: 0 },
    { limit: 2.2 },
    { cursor: 'e30=' },
    { cursor: 'x'.repeat(600) },
  ])
    expect(() => parsePage(input)).toThrow()
  for (const password of ['short', '🎷'.repeat(19), '1'.repeat(65)])
    expect(registration.safeParse({ username: 'friend', password }).success).toBe(false)
  expect(registration.parse({ username: '  Alex_1 ', password: 'Real-Example' }).username).toBe('Alex_1')
})
it('allows an image only or trimmed text but no arbitrary storage URLs', () => {
  expect(newPost.parse({ mediaId: 'pic' }).content).toBe('')
  expect(newPost.parse({ content: ' hi ' })).toEqual({ content: 'hi' })
  for (const body of [
    { content: ' ' },
    { content: 'a'.repeat(501) },
    { content: 'hello', imageUrl: 'https://example.org' },
  ])
    expect(newPost.safeParse(body).success).toBe(false)
})
