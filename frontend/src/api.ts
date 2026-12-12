import type { Payment, PaymentInput, Summary } from './types'

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch('/api' + url, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (!res.ok) {
    let msg = `Ошибка сервера (${res.status})`
    try {
      const body = await res.json()
      if (body && typeof body.error === 'string') msg = body.error
    } catch { /* тело не JSON */ }
    throw new Error(msg)
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}

export interface ListParams { q: string; status: string; semester: string; sort: string; dir: string }

export const api = {
  list(p: ListParams, signal?: AbortSignal) {
    const qs = new URLSearchParams()
    if (p.q) qs.set('q', p.q)
    if (p.status !== 'all') qs.set('status', p.status)
    if (p.semester !== 'all') qs.set('semester', p.semester)
    qs.set('sort', p.sort)
    qs.set('dir', p.dir)
    return request<Payment[]>('/payments?' + qs.toString(), { signal })
  },
  summary(signal?: AbortSignal) {
    return request<Summary>('/summary', { signal })
  },
  create(p: PaymentInput) {
    return request<Payment>('/payments', { method: 'POST', body: JSON.stringify(p) })
  },
  update(id: number, p: PaymentInput) {
    return request<Payment>(`/payments/${id}`, { method: 'PUT', body: JSON.stringify(p) })
  },
  remove(id: number) {
    return request<void>(`/payments/${id}`, { method: 'DELETE' })
  },
}