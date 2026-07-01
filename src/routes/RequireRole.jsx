import { Navigate } from 'react-router'
import { useAuth } from '../contexts/authContext.jsx'

export default function RequireRole({ role, children }) {
  const { user, role: userRole, loading } = useAuth()

  if (loading) {
    return <div className="p-8 text-center text-text-muted">Loading…</div>
  }

  if (!user) {
    return <Navigate to={`/${role}/auth`} replace />
  }

  if (userRole !== role) {
    return (
      <div className="mx-auto max-w-md p-8 text-center text-text-muted">
        This account isn't signed up as a {role}.
      </div>
    )
  }

  return children
}
