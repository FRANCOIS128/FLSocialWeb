import { z } from 'zod'
import pino from 'pino'
import { randomBytes } from 'node:crypto'

const origin = z
  .string()
  .url()
  .refine((value) => {
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && url.origin === value
  }, 'Expected an HTTP origin without a trailing slash')
const flag = z.enum(['true', 'false']).transform((value) => value === 'true')
const schema = z.object({
  NODE_ENV: z.enum(['test', 'production', 'development']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(9090),
  DATABASE_URL: z
    .string()
    .url()
    .regex(/^postgres(ql)?:/),
  REDIS_URL: z
    .string()
    .url()
    .regex(/^rediss?:/)
    .default('redis://127.0.0.1:56379'),
  CACHE_ENABLED: flag.default('true'),
  ACCESS_TOKEN_SECRET: z.string().min(32).optional(),
  CORS_ORIGIN: z
    .string()
    .default('http://localhost:5173,http://localhost:8080')
    .refine((s) => s.split(',').every((v) => origin.safeParse(v.trim()).success)),
  COOKIE_CROSS_SITE: flag.default('false'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  S3_ENDPOINT: origin.default('http://127.0.0.1:59000'),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_BUCKET: z.string().min(3).default('flsocial-dev'),
  S3_ACCESS_KEY: z.string().min(1).optional(),
  S3_SECRET_KEY: z.string().min(1).optional(),
})
const parsed = schema.safeParse(process.env)
if (!parsed.success)
  throw new Error('Invalid configuration: ' + parsed.error.issues.map((i) => i.path.join('.')).join(', '))
const values = parsed.data
export const origins = values.CORS_ORIGIN.split(',').map((v) => v.trim())
if (
  values.NODE_ENV === 'production' &&
  (!values.ACCESS_TOKEN_SECRET ||
    !values.S3_ACCESS_KEY ||
    !values.S3_SECRET_KEY ||
    !process.env.REDIS_URL ||
    !process.env.S3_BUCKET ||
    !values.S3_ENDPOINT.startsWith('https://') ||
    origins.some((v) => !v.startsWith('https://')))
)
  throw new Error('Configure production credentials, Redis, S3 bucket and HTTPS origins')
export const env = {
  ...values,
  ACCESS_TOKEN_SECRET: values.ACCESS_TOKEN_SECRET ?? randomBytes(48).toString('hex'),
  S3_ACCESS_KEY: values.S3_ACCESS_KEY ?? 'fltest',
  S3_SECRET_KEY: values.S3_SECRET_KEY ?? 'local-test-only',
}
export const logger = pino({ level: env.NODE_ENV === 'test' ? 'silent' : 'info', base: undefined })
