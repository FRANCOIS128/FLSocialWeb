import { Readable } from 'node:stream'
import {
  S3Client, CreateBucketCommand, HeadBucketCommand,
  PutObjectCommand, GetObjectCommand, DeleteObjectCommand,
} from '@aws-sdk/client-s3'
import { env } from '../config.js'

const Bucket = env.S3_BUCKET
const s3 = new S3Client({
  region: env.S3_REGION,
  endpoint: env.S3_ENDPOINT,
  forcePathStyle: true,
  credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
  maxAttempts: 2,
  requestHandler: { connectionTimeout: 3000, requestTimeout: 15000 },
})

export async function prepareStorage() {
  try {
    await s3.send(new HeadBucketCommand({ Bucket }))
  } catch (error) {
    if (env.NODE_ENV === 'production' || !(error instanceof Error && error.name === 'NotFound')) throw error
    try {
      await s3.send(new CreateBucketCommand({ Bucket }))
    } catch (creationError) {
      // Concurrent local workers can both observe an empty installation.
      if (!(creationError instanceof Error && creationError.name === 'BucketAlreadyOwnedByYou')) throw creationError
    }
  }
}

export type Variant = 'source' | 'image' | 'thumbnail'
function key(id: string, variant: Variant) {
  return { Bucket, Key: `media/${id}/${variant}` }
}

export async function putObject(id: string, variant: Variant, Body: Buffer, ContentType: string) {
  await s3.send(new PutObjectCommand({ ...key(id, variant), Body, ContentType }))
}

export async function getObject(id: string, variant: Variant) {
  const { Body } = await s3.send(new GetObjectCommand(key(id, variant)))
  if (!(Body instanceof Readable)) throw new Error('Invalid image response')
  return Body
}

export async function deleteObject(id: string, variant: Variant) {
  await s3.send(new DeleteObjectCommand(key(id, variant)))
}

export function closeStorage() {
  s3.destroy()
}
