import { useState, type FormEvent } from 'react'

import { betaForm } from '../content'
import { cx } from '../lib/cx'

type Fields = { name: string; email: string; org: string; note: string; invite: string }

const initial: Fields = { name: '', email: '', org: '', note: '', invite: '' }
const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())

const fieldClass =
  'h-12 w-full rounded-control-lg border border-line bg-white px-4 text-[15px] text-fg shadow-[0_1px_2px_rgb(56_44_26/0.03)] transition-colors placeholder:text-faint focus:border-accent focus:outline-none'

export function EarlyAccessForm({ withInvite = false }: { withInvite?: boolean }) {
  const [fields, setFields] = useState<Fields>(initial)
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [message, setMessage] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof Fields, string>>>({})

  const set = (key: keyof Fields) => (event: { target: { value: string } }) =>
    setFields((prev) => ({ ...prev, [key]: event.target.value }))

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const errors: Partial<Record<keyof Fields, string>> = {}
    if (!emailOk(fields.email)) errors.email = betaForm.errors.invalid.email
    if (!fields.org.trim()) errors.org = betaForm.errors.invalid.org
    if (!fields.note.trim()) errors.note = betaForm.errors.invalid.note
    setFieldErrors(errors)
    if (Object.keys(errors).length) return

    setStatus('sending')
    setMessage('')
    try {
      const res = await fetch('/api/early-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fields.name.trim(),
          email: fields.email.trim(),
          org: fields.org.trim(),
          note: fields.note.trim(),
          invite: fields.invite.trim(),
        }),
      })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        setStatus('error')
        setMessage(data?.error ?? betaForm.errors.fallback)
        return
      }
      setStatus('sent')
    } catch {
      setStatus('error')
      setMessage(betaForm.errors.network)
    } finally {
      setStatus((prev) => (prev === 'sending' ? 'error' : prev))
    }
  }

  if (status === 'sent') {
    return (
      <div role="status" className="mt-8 border-t border-line pt-8">
        <p className="text-[11px] uppercase tracking-[0.12em] text-accent">{betaForm.sent.title}</p>
        <p className="mt-2 text-[15px] leading-relaxed text-fg/80">{betaForm.sent.body}</p>
      </div>
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate className="mt-8">
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="ea-name" className="mb-2 block text-[13px] font-medium text-fg/80">
            {betaForm.fields.name.label}{' '}
            <span className="font-normal text-faint">(optional)</span>
          </label>
          <input
            id="ea-name"
            name="name"
            autoComplete={betaForm.fields.name.autoComplete}
            placeholder={betaForm.fields.name.placeholder}
            value={fields.name}
            onChange={set('name')}
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor="ea-email" className="mb-2 block text-[13px] font-medium text-fg/80">
            {betaForm.fields.email.label}
          </label>
          <input
            id="ea-email"
            name="email"
            type="email"
            required
            autoComplete={betaForm.fields.email.autoComplete}
            placeholder={betaForm.fields.email.placeholder}
            value={fields.email}
            onChange={set('email')}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? 'ea-error-email' : undefined}
            className={cx(fieldClass, fieldErrors.email && 'border-accent-3')}
          />
          {fieldErrors.email && (
            <p id="ea-error-email" className="mt-1.5 text-[12.5px] text-accent-3">{fieldErrors.email}</p>
          )}
        </div>
      </div>

      <div className="mt-5">
        <label htmlFor="ea-org" className="mb-2 block text-[13px] font-medium text-fg/80">
          {betaForm.fields.org.label}
        </label>
        <input
          id="ea-org"
          name="org"
          required
          autoComplete={betaForm.fields.org.autoComplete}
          placeholder={betaForm.fields.org.placeholder}
          value={fields.org}
          onChange={set('org')}
          aria-invalid={Boolean(fieldErrors.org)}
          aria-describedby={fieldErrors.org ? 'ea-error-org' : undefined}
          className={cx(fieldClass, fieldErrors.org && 'border-accent-3')}
        />
        {fieldErrors.org && <p id="ea-error-org" className="mt-1.5 text-[12.5px] text-accent-3">{fieldErrors.org}</p>}
      </div>

      <div className="mt-5">
        <label htmlFor="ea-note" className="mb-2 block text-[13px] font-medium text-fg/80">
          {betaForm.fields.note.label}
        </label>
        <textarea
          id="ea-note"
          name="note"
          required
          rows={3}
          placeholder={betaForm.fields.note.placeholder}
          value={fields.note}
          onChange={set('note')}
          aria-invalid={Boolean(fieldErrors.note)}
          aria-describedby={fieldErrors.note ? 'ea-error-note' : undefined}
          className="w-full rounded-control-lg border border-line bg-white px-4 py-3 text-[15px] text-fg shadow-[0_1px_2px_rgb(56_44_26/0.03)] transition-colors placeholder:text-faint focus:border-accent focus:outline-none"
        />
        {fieldErrors.note && <p id="ea-error-note" className="mt-1.5 text-[12.5px] text-accent-3">{fieldErrors.note}</p>}
      </div>

      {withInvite && (
        <div className="mt-5">
          <label htmlFor="ea-invite" className="mb-2 block text-[13px] font-medium text-fg/80">
            {betaForm.fields.invite.label}
          </label>
          <input
            id="ea-invite"
            name="invite"
            autoComplete="off"
            placeholder={betaForm.fields.invite.hint}
            value={fields.invite}
            onChange={set('invite')}
            className={fieldClass}
          />
        </div>
      )}

      <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
        <button
          type="submit"
          disabled={status === 'sending'}
          className="inline-flex h-12 shrink-0 items-center justify-center rounded-control-lg bg-accent px-6 text-[15px] font-semibold text-white shadow-[0_10px_24px_-14px_rgb(14_107_98/0.9)] transition-colors hover:bg-[#0a5c54] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {status === 'sending' ? betaForm.sending : betaForm.submit}
        </button>
        <p className="text-[13px] text-muted">{betaForm.intro}</p>
      </div>

      {status === 'error' && message && (
        <p role="alert" className="mt-4 text-[14px] text-accent-3">{message}</p>
      )}
    </form>
  )
}
