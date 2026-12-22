// DTOs mirror the public v1 responses. Dates remain ISO strings in the query cache.
export interface Page<T> {
  items: T[]
  nextCursor: string | null
}

export interface User {
  id: string
  username: string
  displayName: string
  avatar: string
  bio: string | null
}

export interface Person extends User {
  followedByMe: boolean
}

export interface Profile extends Person {
  postCount: number
  followerCount: number
  followingCount: number
}

export interface Auth {
  accessToken: string
  user: User
}

export interface Session {
  id: string
  current: boolean
  createdAt: string
  expiresAt: string
}

export interface Post {
  id: string
  author: User
  content: string
  imageUrl: string | null
  createdAt: string
  updatedAt: string | null
  likedByMe: boolean
  bookmarkedByMe: boolean
  likeCount: number
  commentCount: number
}

export interface Comment {
  id: string
  author: User
  postId: string
  content: string
  parentId: string | null
  createdAt: string
}

export interface Media {
  id: string
  status: 'PENDING' | 'READY' | 'FAILED'
  url: string | null
  thumbnailUrl: string | null
}

export interface Notice {
  id: string
  actor: User
  type: 'LIKE' | 'COMMENT' | 'FOLLOW'
  postId: string | null
  readAt: string | null
  createdAt: string
}

export interface Message {
  id: string
  senderId: string
  content: string
  clientId: string
  createdAt: string
  conversationId: string
}

export interface Conversation {
  id: string
  peer: User
  lastMessage: Message | null
  unreadCount: number
  updatedAt: string
}

export interface Unread {
  messages: number
  notifications: number
}
