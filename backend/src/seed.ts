import bcrypt from 'bcryptjs'
import { db } from './db.js'
import { env, logger } from './config.js'

const url = new URL(env.DATABASE_URL)
if (
  env.NODE_ENV === 'production' ||
  !['localhost', '127.0.0.1', 'db'].includes(url.hostname) ||
  !['/flsocial_e2e', '/flsocial_local'].includes(url.pathname)
)
  throw new Error('Demo seed requires a local demo database')

const people = [
  ['demo', 'Alex Morgan', 'Collecting photos from the long way home.', 1],
  ['minna', 'Minna Park', 'Seoul to Tokyo, one train at a time.', 3],
  ['mira', 'Mira Chen', 'Design, field notes and good coffee.', 2],
  ['tom', 'Tom Reid', 'Always looking for another trail.', 5],
  ['sasha', 'Sasha Lee', 'Based in Melbourne. Usually carrying a camera.', 7],
  ['noah', 'Noah Bell', 'Cycling along the harbour.', 8],
  ['ada', 'Ada Yang', 'Making small prints with big colours.', 6],
  ['lucas', 'Lucas Park', 'Architect and weekend sailor.', 10],
  ['zara', 'Zara Davis', 'Film photos and travel journals.', 9],
] as const
const stories = [
  [1, 'We almost missed the last bus. I’m glad we stayed for blue hour.', 'post/post_10.jpeg'],
  [3, 'First light in the Dolomites. A very good reason to get up at four.', 'post/post_5.jpeg'],
  [2, 'Does anyone have a favourite secondhand bookshop in Carlton? I have a rainy afternoon to fill.', null],
  [4, 'My ride home through Melbourne.', 'highline/highline_6.jpeg'],
  [5, 'Took the ferry instead of the train today.', 'highline/highline_3.jpeg'],
  [0, 'The track was quiet all the way to the lookout.', 'post/post_8.jpeg'],
  [6, 'A colour study from the studio this morning.', 'post/post_6.jpeg'],
  [8, 'One last frame before the subway.', 'highline/highline_1.jpeg'],
  [7, 'Back from a week away with a roll of film to develop.', 'post/post_7.jpeg'],
] as const

try {
  if ((await db.user.count()) === 0) {
    const password = await bcrypt.hash('SocialDemo27', 12)
    await db.$transaction(async (tx) => {
      const now = Date.now()
      const accounts = await Promise.all(
        people.map(([username, displayName, bio, picture], i) =>
          tx.user.create({
            data: {
              username,
              displayName,
              bio,
              password,
              avatar: '/images/profile/profile_' + picture + '.png',
              createdAt: new Date(now - 604800000 - i * 60000),
            },
          }),
        ),
      )
      const posts = await Promise.all(
        stories.map(([author, content, file], i) => {
          const createdAt = new Date(now - (i + 1) ** 2 * 12 * 60000)
          return tx.post.create({
            data: {
              authorId: accounts[author].id,
              content,
              imageUrl: file ? '/images/' + file : null,
              createdAt,
              updatedAt: createdAt,
            },
          })
        }),
      )
      for (const [i, post] of posts.entries()) {
        await tx.like.createMany({
          data: accounts
            .slice(1, 8 - (i % 5))
            .filter((a) => a.id !== post.authorId)
            .map((a) => ({ userId: a.id, postId: post.id })),
        })
      }
      for (const [i, content] of [
        'That sky! Was this in Kawaguchiko?',
        'The reflection in that window is beautiful.',
      ].entries()) {
        await tx.comment.create({ data: { postId: posts[0].id, authorId: accounts[3 + i].id, content } })
      }
      await tx.follow.createMany({
        data: [1, 4].map((i) => ({ followerId: accounts[0].id, followingId: accounts[i].id })),
      })
    })
    logger.info('Demo dataset created')
  } else logger.info('Existing data detected, skipping demo seed')
} finally {
  await db.$disconnect()
}
