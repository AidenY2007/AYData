import { Link } from 'react-router'
import { signOut } from 'firebase/auth'
import { auth } from '../lib/firebase.js'
import { useAuth } from '../contexts/authContext.jsx'
import Button from './ui/Button.jsx'

export default function NavBar() {
  const { user, role, profile } = useAuth()

  return (
    <header className="border-b border-border">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <Link to="/" className="text-lg font-semibold tracking-tight">
          AYData
        </Link>
        <nav className="flex items-center gap-4 text-sm">
          {user && role ? (
            <>
              <Link to={`/${role}`} className="text-text-muted hover:text-text">
                {profile?.firstName ? `${profile.firstName}'s portal` : 'My portal'}
              </Link>
              <Button variant="ghost" onClick={() => signOut(auth)}>
                Sign out
              </Button>
            </>
          ) : (
            <>
              <Link to="/client/auth" className="text-text-muted hover:text-text">
                Client
              </Link>
              <Link to="/node/auth" className="text-text-muted hover:text-text">
                Node
              </Link>
            </>
          )}
          <Link to="/admin" className="text-text-muted hover:text-text">
            Admin
          </Link>
        </nav>
      </div>
    </header>
  )
}
