import { useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { preview, thumbnail } from './images'
import { Brand, Dialog } from './ui'
import './demo-preview.css'

// A small, read-only selection from the public seed. Never cache visitor activity here.
const samples = [
  {
    name: 'Minna Park',
    handle: 'minna',
    avatar: 3,
    text: 'We almost missed the last bus. I’m glad we stayed for blue hour.',
    photo: '/images/post/post_10.jpeg',
  },
  {
    name: 'Tom Reid',
    handle: 'tom',
    avatar: 5,
    text: 'First light in the Dolomites. A very good reason to get up at four.',
    photo: '/images/post/post_5.jpeg',
  },
  {
    name: 'Mira Chen',
    handle: 'mira',
    avatar: 2,
    text: 'Does anyone have a favourite secondhand bookshop in Carlton? I have a rainy afternoon to fill.',
  },
  {
    name: 'Sasha Lee',
    handle: 'sasha',
    avatar: 7,
    text: 'My ride home through Melbourne.',
    photo: '/images/highline/highline_6.jpeg',
  },
  {
    name: 'Noah Bell',
    handle: 'noah',
    avatar: 8,
    text: 'Took the ferry instead of the train today.',
    photo: '/images/highline/highline_3.jpeg',
  },
  {
    name: 'Alex Morgan',
    handle: 'demo',
    avatar: 1,
    text: 'The track was quiet all the way to the lookout.',
    photo: '/images/post/post_8.jpeg',
  },
  {
    name: 'Ada Yang',
    handle: 'ada',
    avatar: 6,
    text: 'A colour study from the studio this morning.',
    photo: '/images/post/post_6.jpeg',
  },
]

type Sample = (typeof samples)[number]

function Author({ name, handle, avatar }: Sample) {
  const path = '/images/profile/profile_' + avatar + '.png'
  return (
    <div className="flex items-center gap-3 leading-[1.35]">
      <span className="avatar size-11">
        <img loading="lazy" src={preview(path)?.src ?? path} alt="" />
      </span>
      <div>
        <strong className="block">{name}</strong>
        <span className="block meta">@{handle}</span>
      </div>
    </div>
  )
}

export function DemoPreview({ failed, retry }: { failed: boolean; retry: () => void }) {
  const [selected, setSelected] = useState<Sample>()
  return (
    <div className="shell demo-preview">
      <div className="sidebar">
        <header className="masthead flex items-center">
          <Brand />
        </header>
        <p className="meta mt-6 hidden min-[841px]:block">
          Explore the sample posts or open a photo. The feed updates automatically when the demo
          connects.
        </p>
      </div>
      <main className="main">
        <header className="heading flex items-center justify-between gap-3">
          <div>
            <h1>Sample feed</h1>
            <p className="meta" role="status">
              {failed
                ? 'Couldn’t connect to the live demo.'
                : 'Connecting to the live demo. This may take a minute.'}
            </p>
          </div>
          {failed ? (
            <button type="button" className="primary" onClick={retry}>
              Try again
            </button>
          ) : (
            <LoaderCircle aria-hidden="true" className="accent shrink-0 animate-spin" size={20} />
          )}
        </header>
        {samples.map((sample, index) => {
          const image = sample.photo ? preview(sample.photo) : undefined
          return (
            <article className="post" key={sample.handle}>
              <Author {...sample} />
              <p className="copy">{sample.text}</p>
              {sample.photo && (
                <button
                  type="button"
                  className="photo"
                  aria-label={'Enlarge photo by ' + sample.name}
                  onClick={() => setSelected(sample)}
                >
                  <img
                    src={image?.src ?? sample.photo}
                    alt={'Photo by ' + sample.name}
                    width={image?.width}
                    height={image?.height}
                    loading={index === 0 ? 'eager' : 'lazy'}
                    fetchPriority={index === 0 ? 'high' : 'auto'}
                  />
                </button>
              )}
            </article>
          )
        })}
      </main>
      <aside className="discover">
        <section>
          <h2 className="mb-3">Featured people</h2>
          {samples.slice(0, 4).map((sample) => (
            <div className="person" key={sample.handle}>
              <Author {...sample} />
            </div>
          ))}
        </section>
        <section className="photos">
          <h2 className="mb-4">Recent photos</h2>
          <div className="grid grid-cols-3 gap-1.5">
            {samples.map((sample) =>
              sample.photo ? (
                <button
                  type="button"
                  key={sample.handle}
                  aria-label={'View photo by ' + sample.name}
                  onClick={() => setSelected(sample)}
                >
                  <img src={thumbnail(sample.photo)} alt="" loading="lazy" />
                </button>
              ) : null,
            )}
          </div>
        </section>
      </aside>
      {selected?.photo && (
        <Dialog title={selected.name} close={() => setSelected(undefined)}>
          <img className="zoom" src={selected.photo} alt={'Photo by ' + selected.name} />
        </Dialog>
      )}
    </div>
  )
}
