import { defineParams } from '@sveltejs/kit/params'
import { HANDLE_PATTERN } from '#lib/spaces.ts'

export const params = defineParams({
  // A traveller's space, /@handle. Kept whole, @ and all, so resolve() writes it back into a link as it came
  space: param => param.startsWith('@') && HANDLE_PATTERN.test(param.slice(1))
    ? param
    : undefined,
})
