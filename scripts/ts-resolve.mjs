/**
 * Test-only resolve hook: lets `node --experimental-strip-types` load the Vercel function
 * sources in api/, which import sibling TypeScript files with `.js` specifiers (what the
 * Vercel builder expects). A relative `./x.js` that does not exist falls back to `./x.ts`.
 *
 * Use: node --experimental-strip-types --import ./scripts/ts-resolve.mjs scripts/check-gas-drop.ts
 */
import { register } from 'node:module'

register(
  'data:text/javascript,' +
    encodeURIComponent(`
      export async function resolve(specifier, context, next) {
        try {
          return await next(specifier, context)
        } catch (err) {
          if (err?.code === 'ERR_MODULE_NOT_FOUND' && /^\\.{1,2}\\//.test(specifier) && specifier.endsWith('.js')) {
            return next(specifier.slice(0, -3) + '.ts', context)
          }
          throw err
        }
      }
    `),
  import.meta.url
)
