import { defineConfig } from 'prisma/config'

// A legacy hosting integration used schema push during its build.
// Only reviewed migrations may change a v2 database.
if (process.argv.includes('db') && process.argv.includes('push')) {
  throw new Error('FLsocial blocks prisma db push. Review docs/deployment.md and use versioned migrations.')
}

export default defineConfig({ schema: 'prisma/schema.prisma', migrations: { path: 'prisma/migrations' } })
