import type { IRequest } from '@115master/shared'
import { describe, expect, it, vi } from 'vitest'
import { FileApiClient } from '../clients/file/client.ts'
import { Crypto115 } from '../core/crypto.ts'

function createMockRequest(get = vi.fn(), post = vi.fn()): IRequest {
  return { get, post, request: vi.fn() }
}

function jsonResponse(data: unknown) {
  return Promise.resolve(new Response(JSON.stringify(data)))
}

function createClient(get = vi.fn(), post = vi.fn()) {
  const fetchRequest = createMockRequest(get, post)
  return {
    client: new FileApiClient({
      fetchRequest,
      proApiRequest: fetchRequest,
      crypto115: new Crypto115(),
    }),
    get,
    post,
  }
}

describe('file description API', () => {
  it('reads file description via GET /files/desc', async () => {
    const { client, get } = createClient(
      vi.fn().mockImplementation(() => jsonResponse({
        state: true,
        desc: 'hello',
      })),
    )

    const res = await client.getFileDesc({ file_id: '123456' })
    expect(res.state).toBe(true)
    expect(res.desc).toBe('hello')
    expect(get).toHaveBeenCalledTimes(1)
    expect(get.mock.calls[0][0]).toContain('/files/desc')
    expect(get.mock.calls[0][1]).toEqual({
      params: {
        compat: 1,
        new_html: 1,
        format: 'json',
        file_id: '123456',
      },
    })
  })

  it('writes file description via POST /files/edit with fid and file_desc', async () => {
    const { client, post } = createClient(
      undefined,
      vi.fn().mockImplementation(() => jsonResponse({
        state: true,
        error: '',
        errno: '',
        file_description: '[115M:VIDEO:v1]\nrate=5\n[/115M]',
      })),
    )

    const res = await client.setFileDesc({
      file_id: '123456',
      file_desc: '[115M:VIDEO:v1]\nrate=5\n[/115M]',
    })

    expect(res.state).toBe(true)
    expect(post).toHaveBeenCalledTimes(1)
    expect(post.mock.calls[0][0]).toContain('/files/edit')
    expect(post.mock.calls[0][1]).toEqual({
      data: {
        fid: '123456',
        file_desc: '[115M:VIDEO:v1]\nrate=5\n[/115M]',
      },
    })
  })
})
