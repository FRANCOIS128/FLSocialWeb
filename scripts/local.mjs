import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'

const root = fileURLToPath(new URL('../', import.meta.url))
const action = process.argv[2]
const e2e = action !== 'test-db'
const database = e2e ? 'flsocial_e2e' : 'flsocial_test'
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  NODE_ENV: 'test',
  PORT: '9090',
  DATABASE_URL: 'postgresql://fltest:local-test-only@127.0.0.1:55432/' + database + '?connection_limit=12',
  REDIS_URL: 'redis://127.0.0.1:56379/' + (e2e ? 2 : 1),
  ACCESS_TOKEN_SECRET: randomBytes(48).toString('hex'),
  S3_ENDPOINT: 'http://127.0.0.1:59000',
  S3_REGION: 'us-east-1',
  S3_BUCKET: e2e ? 'flsocial-e2e' : 'flsocial-test',
  S3_ACCESS_KEY: 'fltest',
  S3_SECRET_KEY: 'local-test-only',
  CORS_ORIGIN: 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:5178,http://127.0.0.1:5178',
}
function run(bin, args, options = {}) {
  const result = spawnSync(bin, args, { cwd: root, stdio: 'inherit', env, ...options })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
if (action === 'test-db' || action === 'e2e-db') {
  if (e2e)
    run(
      'docker',
      [
        'compose',
        '-f',
        'compose.test.yaml',
        'exec',
        '-T',
        'db',
        'psql',
        '-X',
        '-U',
        'fltest',
        '-d',
        'flsocial_test',
        '-v',
        'ON_ERROR_STOP=1',
      ],
      {
        input:
          "SELECT 'CREATE DATABASE flsocial_e2e' WHERE NOT EXISTS(SELECT FROM pg_database WHERE datname='flsocial_e2e') \\gexec\n",
        stdio: ['pipe', 'inherit', 'inherit'],
      },
    )
  run('npm', ['--prefix', 'backend', 'run', 'migrate'])
} else if (['server', 'worker', 'seed'].includes(action)) {
  const child = spawn(process.execPath, ['backend/dist/' + action + '.js'], {
    cwd: root,
    stdio: 'inherit',
    env,
  })
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
  child.once('exit', (code) => {
    process.exitCode = code ?? 1
  })
} else throw new Error('Expected test-db, e2e-db, server, worker or seed')
