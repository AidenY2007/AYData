import { useState } from 'react'
import { useNavigate } from 'react-router'
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth'
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { auth, db } from '../lib/firebase.js'
import Card from '../components/ui/Card.jsx'
import Input from '../components/ui/Input.jsx'
import Button from '../components/ui/Button.jsx'
import googleLogo from '../assets/google.svg.png'

export default function AuthForm({ role, title, description }) {
  const navigate = useNavigate()
  const [mode, setMode] = useState('login')
  const [firstName, setFirstName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, email, password)
        await setDoc(doc(db, 'users', cred.user.uid), {
          role,
          firstName,
          email,
          createdAt: serverTimestamp(),
          walletAddress: null,
          registeredOnChain: false,
        })
      } else {
        await signInWithEmailAndPassword(auth, email, password)
      }
      navigate(`/${role}`)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleGoogleSignIn() {
    setError(null)
    setSubmitting(true)
    try {
      const cred = await signInWithPopup(auth, new GoogleAuthProvider())
      const userRef = doc(db, 'users', cred.user.uid)
      const snap = await getDoc(userRef)

      if (!snap.exists()) {
        await setDoc(userRef, {
          role,
          firstName: cred.user.displayName?.split(' ')[0] || 'User',
          email: cred.user.email,
          createdAt: serverTimestamp(),
          walletAddress: null,
          registeredOnChain: false,
        })
      } else if (snap.data().role !== role) {
        setError(`This Google account is already signed up as a ${snap.data().role}.`)
        return
      }

      navigate(`/${role}`)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto max-w-md px-6 py-16">
      <h1 className="mb-1 text-2xl font-semibold">{title}</h1>
      <p className="mb-8 text-sm text-text-muted">{description}</p>

      <Card>
        <div className="mb-6 flex gap-2 rounded-lg bg-bg p-1">
          <button
            className={`flex-1 rounded-md py-2 text-sm font-medium transition-colors ${
              mode === 'login' ? 'bg-surface text-text' : 'text-text-muted'
            }`}
            onClick={() => setMode('login')}
            type="button"
          >
            Log in
          </button>
          <button
            className={`flex-1 rounded-md py-2 text-sm font-medium transition-colors ${
              mode === 'signup' ? 'bg-surface text-text' : 'text-text-muted'
            }`}
            onClick={() => setMode('signup')}
            type="button"
          >
            Sign up
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {mode === 'signup' && (
            <Input
              id="firstName"
              label="First name"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              required
            />
          )}
          <Input
            id="email"
            type="email"
            label="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <Input
            id="password"
            type="password"
            label="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
          />

          {error && <p className="text-sm text-danger">{error}</p>}

          <Button type="submit" disabled={submitting} className="mt-2">
            {submitting ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Log in'}
          </Button>
        </form>

        <div className="my-4 flex items-center gap-3">
          <div className="h-px flex-1 bg-border" />
          <span className="text-xs text-text-muted">or</span>
          <div className="h-px flex-1 bg-border" />
        </div>

        <Button
          type="button"
          variant="secondary"
          onClick={handleGoogleSignIn}
          disabled={submitting}
          className="w-full"
        >
          <img src={googleLogo} alt="" className="h-4 w-4" />
          Continue with Google
        </Button>
      </Card>
    </div>
  )
}
