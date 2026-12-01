import * as z from 'zod/v4'

export const FINDING_TYPES = ['domain', 'ip', 'email', 'handle', 'alias', 'wallet', 'other']
export const DEFAULT_LIMIT = 25
export const MAX_QUERY_LENGTH = 240

export const searchInput = z.strictObject({
  query: z.string().max(MAX_QUERY_LENGTH).optional()
    .describe('Search in entities and notes, in Estonian or English.'),
  type: z.enum(FINDING_TYPES).optional(),
  caseId: z.string().trim().min(1).max(100).optional(),
  includeDuplicates: z.boolean().optional()
    .describe('Include findings whose content repeats an earlier finding. Defaults to false.'),
  limit: z.int().min(1).max(100).optional().describe('Page size, defaults to 25.'),
  offset: z.int().min(0).optional().describe('Number of matching findings to skip.'),
})

export const findingInput = z.strictObject({
  id: z.string().trim().min(1).max(100).describe('The id returned by search_findings.'),
})
