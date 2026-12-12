export type Status = 'paid' | 'pending' | 'overdue'

export interface Payment {
  id: number
  student: string
  group: string
  semester: string
  amount: number
  dueDate: string
  paidAt: string | null
  note: string
  createdAt: string
  status: Status
}

export type PaymentInput = Omit<Payment, 'id' | 'createdAt' | 'status'>

export interface Bucket { count: number; sum: number }

export interface Summary {
  total: Bucket
  paid: Bucket
  pending: Bucket
  overdue: Bucket
  paidShare: number
  semesters: string[]
  nextDue: Payment | null
  today: string
}

export const STATUS_LABEL: Record<Status, string> = {
  paid: 'Оплачено',
  pending: 'Ожидает',
  overdue: 'Просрочено',
}

export const fmtMoney = (n: number) =>
  new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 }).format(n)

export const fmtDate = (iso: string) =>
  new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso + 'T00:00:00'))

export const todayISO = () => {
  const d = new Date()
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export const plural = (n: number) => {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return 'платежей'
  if (b > 1 && b < 5) return 'платежа'
  if (b === 1) return 'платёж'
  return 'платежей'
}