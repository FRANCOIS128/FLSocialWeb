# FLsocial 2.0

Browse photo posts without an account. Sign in to follow a photographer, reply to a post or start a private conversation.

**[Live Demo](https://flsocial-v2.vercel.app/)** · [View Code](backend/src/) · [Run locally](#run-locally) · [Developer guide](docs/guide.md)

The app shows sample photos while the server starts. You can open a photo straight away. Once the server is ready, the feed switches to live posts. The shared demo resets on restart, so please use sample content only.

<a href="https://flsocial-v2.vercel.app/"><img src="docs/screenshots/home.png" width="720" alt="FLsocial feed with a photo of Mount Fuji, a new post box and people to follow"></a>

## How messages survive a disconnect

The React client sends messages through the Express API. PostgreSQL stores the conversation, and Socket.IO tells the client when to refresh. On reconnect, the client fetches the latest messages. If a send is retried, a unique key keeps the same message from appearing twice.

[Message handling](backend/src/live/conversations.ts) · [Concurrent retry test](backend/tests/live.test.ts) · [Image processing](docs/async.md) · [Feed benchmarks](benchmarks/README.md)

## Run locally

Run this from the project folder with Docker and Compose v2 installed.

```sh
docker compose up --build
```

Open [localhost:8080](http://localhost:8080). To test messaging, register two local accounts in separate browser profiles and send a message between them.
