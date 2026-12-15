// All calls to the FastAPI backend live here. Pages never build URLs themselves.

async function request(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  })
  if (!res.ok) {
    let message = `Request failed (${res.status})`
    try {
      const body = await res.json()
      if (typeof body.detail === 'string') message = body.detail
      else if (Array.isArray(body.detail)) message = body.detail.map((d) => d.msg).join('; ')
    } catch {
      /* body was not JSON; keep the generic message */
    }
    const error = new Error(message)
    error.status = res.status
    throw error
  }
  return res.json()
}

const enc = encodeURIComponent

function query(params) {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
  return entries.length ? `?${new URLSearchParams(entries)}` : ''
}

export const api = {
  criterion: () => request('/criterion'),
  projects: () => request('/projects'),
  revisions: () => request('/revisions'),
  result: (project, revision) => request(`/projects/${enc(project)}/revisions/${enc(revision)}`),
  trace: (project) => request(`/projects/${enc(project)}/trace`),
  compare: (project, base, target) => request(`/projects/${enc(project)}/compare${query({ base, target })}`),
  demands: (filters = {}) => request(`/demands${query(filters)}`),
  demand: (id) => request(`/demands/${id}`),
  createDemand: (body) => request('/demands', { method: 'POST', body: JSON.stringify(body) }),
  updateDemand: (id, body) => request(`/demands/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  runImport: () => request('/import', { method: 'POST' }),
  importFiles: () => request('/import/files'),
}
