import { z } from 'zod'

// Browser builds disallow dynamic code generation. Skip Zod's eval capability probe.
z.config({ jitless: true })

export { z }
