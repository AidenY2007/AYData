import { useState } from 'react'
import { useNavigate } from 'react-router'
import { signInAnonymously } from 'firebase/auth'
import { httpsCallable } from 'firebase/functions'
import { auth, functions } from '../lib/firebase.js'
import Card from '../components/ui/Card.jsx'
import Input from '../components/ui/Input.jsx'
import Button from '../components/ui/Button.jsx'

export default function AdminGate() {
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      if (!auth.currentUser) {
        await signInAnonymously(auth)
      }
      const checkAdminCode = httpsCallable(functions, 'checkAdminCode')
      await checkAdminCode({ code })
      await auth.currentUser.getIdToken(true)
      navigate('/admin/dashboard')
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto max-w-sm px-6 py-24">
      <h1 className="mb-1 text-2xl font-semibold">Admin</h1>
      <p className="mb-8 text-sm text-text-muted">Enter the admin access code.</p>
      <Card>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Input
            id="code"
            type="password"
            label="Access code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
          />
          {error && <p className="text-sm text-danger">{error}</p>}
          <Button type="submit" disabled={submitting}>
            {submitting ? 'Checking…' : 'Enter'}
          </Button>
        </form>
      </Card>
    </div>
  )
}
