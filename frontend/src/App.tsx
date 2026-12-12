import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api, type ListParams } from './api'
import {
  fmtDate, fmtMoney, plural, STATUS_LABEL, todayISO,
  type Payment, type PaymentInput, type Status, type Summary,
} from './types'

type ModalState = { mode: 'create' } | { mode: 'edit'; payment: Payment } | null
interface Toast { id: number; text: string; kind: 'ok' | 'err'; undo?: () => void }

export default function App() {
  const [rows, setRows] = useState<Payment[]>([])
  const [sum, setSum] = useState<Summary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [status, setStatus] = useState('all')
  const [semester, setSemester] = useState('all')
  const [sort, setSort] = useState<'dueDate' | 'amount'>('dueDate')
  const [dir, setDir] = useState<'asc' | 'desc'>('asc')
  const [modal, setModal] = useState<ModalState>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const toastId = useRef(0)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 300)
    return () => clearTimeout(t)
  }, [q])

  const notify = useCallback((text: string, kind: 'ok' | 'err' = 'ok', undo?: () => void) => {
    const id = ++toastId.current
    setToasts(ts => [...ts, { id, text, kind, undo }])
    setTimeout(() => setToasts(ts => ts.filter(t => t.id !== id)), 5000)
  }, [])

  const params: ListParams = useMemo(
    () => ({ q: debouncedQ, status, semester, sort, dir }),
    [debouncedQ, status, semester, sort, dir],
  )

  const reload = useCallback(async (signal?: AbortSignal) => {
    const [list, s] = await Promise.all([api.list(params, signal), api.summary(signal)])
    setRows(list)
    setSum(s)
    setError(null)
  }, [params])

  useEffect(() => {
    const ac = new AbortController()
    setLoading(true)
    reload(ac.signal)
      .catch(e => { if ((e as Error).name !== 'AbortError') setError((e as Error).message) })
      .finally(() => { if (!ac.signal.aborted) setLoading(false) })
    return () => ac.abort()
  }, [reload])

  const refresh = useCallback(async () => {
    try { await reload() } catch (e) { setError((e as Error).message) }
  }, [reload])

  const savePayment = async (input: PaymentInput) => {
    if (modal?.mode === 'edit') {
      await api.update(modal.payment.id, input)
      notify('Платёж обновлён')
    } else {
      await api.create(input)
      notify('Платёж добавлен')
    }
    setModal(null)
    await refresh()
  }

  const togglePaid = async (p: Payment) => {
    const paidAt = p.status === 'paid' ? null : todayISO()
    const nextStatus: Status = paidAt ? 'paid' : p.dueDate < todayISO() ? 'overdue' : 'pending'
    setRows(rs => rs.map(r => (r.id === p.id ? { ...r, paidAt, status: nextStatus } : r)))
    try {
      await api.update(p.id, { student: p.student, group: p.group, semester: p.semester, amount: p.amount, dueDate: p.dueDate, note: p.note, paidAt })
      notify(paidAt ? 'Отмечено как оплачено' : 'Отметка оплаты снята')
    } catch (e) {
      notify((e as Error).message, 'err')
    }
    await refresh()
  }

  const removePayment = async (p: Payment) => {
    setRows(rs => rs.filter(r => r.id !== p.id))
    try {
      await api.remove(p.id)
      notify(`Удалено: ${p.student}`, 'ok', async () => {
        try {
          await api.create({ student: p.student, group: p.group, semester: p.semester, amount: p.amount, dueDate: p.dueDate, paidAt: p.paidAt, note: p.note })
          notify('Запись восстановлена')
          await refresh()
        } catch (e) { notify((e as Error).message, 'err') }
      })
    } catch (e) {
      notify((e as Error).message, 'err')
    }
    await refresh()
  }

  const toggleSort = (key: 'dueDate' | 'amount') => {
    if (sort === key) setDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else { setSort(key); setDir('asc') }
  }

  const filtersActive = q !== '' || status !== 'all' || semester !== 'all'
  const resetFilters = () => { setQ(''); setStatus('all'); setSemester('all') }
  const arrow = (key: string) => (sort === key ? <span className="arrow">{dir === 'asc' ? '▲' : '▼'}</span> : null)

  const cards = sum
    ? [
        { label: 'Начислено', b: sum.total, cls: 'total' },
        { label: 'Оплачено', b: sum.paid, cls: 'paid' },
        { label: 'Ожидает', b: sum.pending, cls: 'pending' },
        { label: 'Просрочено', b: sum.overdue, cls: 'overdue' },
      ]
    : []

  return (
    <div className="page">
      <header className="top">
        <div className="brand">
          <div className="logo">₽</div>
          <div>
            <h1>Трекер платежей студента</h1>
            <p>Университет «Синергия» · учебный прототип · демо-данные</p>
          </div>
        </div>
        <div className="top-actions">
          <button className="btn ghost light" onClick={refresh}>⟳ Обновить</button>
          <button className="btn primary" onClick={() => setModal({ mode: 'create' })}>+ Добавить платёж</button>
        </div>
      </header>

      <main className="wrap">
        <section className="cards">
          {sum
            ? cards.map(c => (
                <article key={c.cls} className={`card ${c.cls}`}>
                  <span className="card-label">{c.label}</span>
                  <span className="card-value">{fmtMoney(c.b.sum)}</span>
                  <span className="card-sub">{c.b.count} {plural(c.b.count)}</span>
                </article>
              ))
            : [0, 1, 2, 3].map(k => <div key={k} className="card sk-card" />)}
        </section>

        {sum && (
          <section className="panel progress-panel">
            <div className="progress-head">
              <span>Оплачено <b>{sum.paidShare}%</b> начисленной суммы</span>
              {sum.nextDue ? (
                <span className="next">
                  Ближайший срок: <b>{fmtDate(sum.nextDue.dueDate)}</b> · {sum.nextDue.student} · <b>{fmtMoney(sum.nextDue.amount)}</b>
                </span>
              ) : (
                <span className="next ok">Все счета оплачены</span>
              )}
            </div>
            <div className="track"><div className="fill" style={{ width: `${sum.paidShare}%` }} /></div>
          </section>
        )}

        <section className="toolbar">
          <input
            className="search" type="search" placeholder="Поиск: студент, группа, заметка…"
            value={q} onChange={e => setQ(e.target.value)} aria-label="Поиск"
          />
          <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Фильтр по статусу">
            <option value="all">Все статусы</option>
            <option value="pending">Ожидает</option>
            <option value="overdue">Просрочено</option>
            <option value="paid">Оплачено</option>
          </select>
          <select value={semester} onChange={e => setSemester(e.target.value)} aria-label="Фильтр по семестру">
            <option value="all">Все семестры</option>
            {(sum?.semesters ?? []).map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          {filtersActive && <button className="btn ghost" onClick={resetFilters}>Сбросить</button>}
          <span className="found">Найдено: {rows.length}</span>
        </section>

        {error && (
          <div className="banner" role="alert">
            <span>Не удалось связаться с сервером: {error}. Проверьте, что backend запущен.</span>
            <button className="btn ghost" onClick={refresh}>Повторить</button>
          </div>
        )}

        <section className="panel table-panel">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Студент</th>
                  <th>Семестр</th>
                  <th aria-sort={sort === 'amount' ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" className="th-sort" onClick={() => toggleSort('amount')}>Сумма {arrow('amount')}</button>
                  </th>
                  <th aria-sort={sort === 'dueDate' ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                    <button type="button" className="th-sort" onClick={() => toggleSort('dueDate')}>Срок оплаты {arrow('dueDate')}</button>
                  </th>
                  <th>Статус</th>
                  <th>Оплачен</th>
                  <th>Действия</th>
                </tr>
              </thead>
              <tbody>
                {loading && rows.length === 0 ? (
                  <tr><td colSpan={7}><div className="skeletons">{[0, 1, 2, 3].map(k => <div key={k} className="sk" />)}</div></td></tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <div className="empty">
                        <div className="empty-icon">₽</div>
                        <p>Платежей не найдено. Измените фильтры или добавьте первый платёж.</p>
                        <button className="btn primary" onClick={() => setModal({ mode: 'create' })}>+ Добавить платёж</button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  rows.map((p, i) => (
                    <tr key={p.id} className={`row-in${p.status === 'overdue' ? ' overdue' : ''}`} style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }}>
                      <td><span className="name" title={p.note || undefined}>{p.student}</span><span className="sub">{p.group || '—'}</span></td>
                      <td className="muted">{p.semester}</td>
                      <td className="money">{fmtMoney(p.amount)}</td>
                      <td>{fmtDate(p.dueDate)}</td>
                      <td><span className={`chip ${p.status}`}>{STATUS_LABEL[p.status]}</span></td>
                      <td className="muted">{p.paidAt ? fmtDate(p.paidAt) : '—'}</td>
                      <td>
                        <div className="row-actions">
                          <button className={`icon ${p.status === 'paid' ? 'unpay' : 'pay'}`} title={p.status === 'paid' ? 'Снять отметку оплаты' : 'Отметить оплаченным'} onClick={() => togglePaid(p)}>{p.status === 'paid' ? '↩' : '✓'}</button>
                          <button className="icon" title="Редактировать" onClick={() => setModal({ mode: 'edit', payment: p })}>✎</button>
                          <button className="icon del" title="Удалить" onClick={() => removePayment(p)}>✕</button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="foot">
          Данные синтетические. Прототип не выполняет реальных платежей и не обрабатывает персональные данные.
          <span className="tech">Go · Gin · PostgreSQL · React · TypeScript</span>
        </footer>
      </main>

      {modal && (
        <PaymentModal
          state={modal}
          semesters={sum?.semesters ?? []}
          onClose={() => setModal(null)}
          onSave={savePayment}
        />
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map(t => {
          const undo = t.undo
          return (
            <div key={t.id} className={`toast ${t.kind}`}>
              <span>{t.text}</span>
              {undo && <button onClick={() => { undo(); setToasts(ts => ts.filter(x => x.id !== t.id)) }}>Вернуть</button>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function PaymentModal({ state, semesters, onClose, onSave }: {
  state: Exclude<ModalState, null>
  semesters: string[]
  onClose: () => void
  onSave: (input: PaymentInput) => Promise<void>
}) {
  const editing = state.mode === 'edit' ? state.payment : null
  const [form, setForm] = useState<PaymentInput>({
    student: editing?.student ?? '',
    group: editing?.group ?? '',
    semester: editing?.semester ?? (semesters[semesters.length - 1] ?? ''),
    amount: editing?.amount ?? 40000,
    dueDate: editing?.dueDate ?? '',
    paidAt: editing?.paidAt ?? null,
    note: editing?.note ?? '',
  })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function set<K extends keyof PaymentInput>(k: K, v: PaymentInput[K]) {
    setForm(f => ({ ...f, [k]: v }))
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!form.student.trim()) { setErr('Укажите ФИО студента'); return }
    if (!form.semester.trim()) { setErr('Укажите семестр'); return }
    if (!form.dueDate) { setErr('Укажите срок оплаты'); return }
    if (!Number.isFinite(form.amount) || form.amount <= 0) { setErr('Сумма должна быть больше нуля'); return }
    setBusy(true)
    setErr(null)
    try {
      await onSave({ ...form, student: form.student.trim(), semester: form.semester.trim(), note: form.note.trim() })
    } catch (ex) {
      setErr((ex as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Платёж" onClick={e => e.stopPropagation()}>
        <h2>{editing ? 'Редактировать платёж' : 'Новый платёж'}</h2>
        <form onSubmit={submit} className="form-grid">
          <label className="full">ФИО студента
            <input autoFocus value={form.student} onChange={e => set('student', e.target.value)} placeholder="Например: Анна Соколова" />
          </label>
          <label>Группа
            <input value={form.group} onChange={e => set('group', e.target.value)} placeholder="ИТ-211" />
          </label>
          <label>Семестр
            <input list="semesters" value={form.semester} onChange={e => set('semester', e.target.value)} placeholder="2026/27 · семестр 2" />
            <datalist id="semesters">{semesters.map(s => <option key={s} value={s} />)}</datalist>
          </label>
          <label>Сумма, ₽
            <input type="number" min={1} step={500} value={form.amount} onChange={e => set('amount', e.target.value === '' ? 0 : Number(e.target.value))} />
          </label>
          <label>Срок оплаты
            <input type="date" value={form.dueDate} onChange={e => set('dueDate', e.target.value)} />
          </label>
          <label className="full">Заметка
            <input value={form.note} onChange={e => set('note', e.target.value)} placeholder="Необязательно" />
          </label>
          <label className="check full">
            <input type="checkbox" checked={!!form.paidAt} onChange={e => set('paidAt', e.target.checked ? (form.paidAt ?? todayISO()) : null)} />
            Оплачен{form.paidAt ? ` (${fmtDate(form.paidAt)})` : ''}
          </label>
          {err && <div className="form-err full" role="alert">{err}</div>}
          <div className="modal-actions full">
            <button type="button" className="btn ghost" onClick={onClose}>Отмена</button>
            <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}