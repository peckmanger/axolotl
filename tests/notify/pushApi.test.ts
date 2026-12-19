import type { SupabaseClient } from '@supabase/supabase-js'
import { saveById } from '../../src/notify/pushApi'

// A stand-in for the bits of supabase-js saveById uses, recording the calls.
function fake(existing: Set<string>) {
  const calls: string[] = []
  const client = {
    from: (table: string) => ({
      update: (patch: Record<string, unknown>) => ({
        eq: (_col: string, id: string) => {
          calls.push(`update ${table} ${id} ${'id' in patch ? 'WITH ID' : ''}`.trim())
          const res = { data: existing.has(id) ? [{ id }] : [], error: null }
          return Object.assign(Promise.resolve(res), { select: () => Promise.resolve(res) })
        },
      }),
      insert: (row: { id: string }) => {
        calls.push(`insert ${table} ${row.id}`)
        existing.add(row.id)
        return Promise.resolve({ error: null })
      },
      upsert: () => {
        throw new Error('upsert must not be used: it needs update rights on id')
      },
    }),
  }
  return { client: client as unknown as SupabaseClient, calls }
}

describe('saveById', () => {
  it('inserts a device the first time, and never sends the id in an update', async () => {
    const { client, calls } = fake(new Set())
    await saveById(client, 'devices', { id: 'd1', name: 'iPhone' })
    expect(calls).toEqual(['update devices d1', 'insert devices d1'])
  })

  it('updates a known device without inserting', async () => {
    const { client, calls } = fake(new Set(['d1']))
    await saveById(client, 'devices', { id: 'd1', name: 'iPhone' })
    expect(calls).toEqual(['update devices d1'])
  })
})
