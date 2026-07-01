import { Routes, Route } from 'react-router'
import NavBar from './components/NavBar.jsx'
import Home from './routes/Home.jsx'
import ClientAuth from './routes/ClientAuth.jsx'
import NodeAuth from './routes/NodeAuth.jsx'
import AdminGate from './routes/AdminGate.jsx'
import RequireRole from './routes/RequireRole.jsx'
import ClientPortal from './portals/client/ClientPortal.jsx'
import NodePortal from './portals/node/NodePortal.jsx'
import AdminPortal from './portals/admin/AdminPortal.jsx'

export default function App() {
  return (
    <div className="flex min-h-svh flex-col">
      <NavBar />
      <main className="flex-1">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/client/auth" element={<ClientAuth />} />
          <Route path="/node/auth" element={<NodeAuth />} />
          <Route
            path="/client/*"
            element={
              <RequireRole role="client">
                <ClientPortal />
              </RequireRole>
            }
          />
          <Route
            path="/node/*"
            element={
              <RequireRole role="node">
                <NodePortal />
              </RequireRole>
            }
          />
          <Route path="/admin" element={<AdminGate />} />
          <Route path="/admin/*" element={<AdminPortal />} />
        </Routes>
      </main>
    </div>
  )
}
