import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { hz, mm, trimNumber } from '../format.js'
import { Dialog, Menu, StatusBadge } from './ui.jsx'

/**
 * Raise a demand. With `result` it comes from that finding (origin is recorded);
 * without, it is a manual demand and the engineer picks the project.
 */
export default function CreateDemandDialog({ result, projects = [], onClose, onCreated }) {
  const { toast, projects: projectList } = useApp()
  const navigate = useNavigate()
  const [project, setProject] = useState(result?.project ?? projects[0] ?? '')
  const [description, setDescription] = useState(
    result && result.peak_frequency_hz === null
      ? `Investigate inconclusive ${result.project} result in ${result.revision} (no samples to assess from ${trimNumber(result.range_min_hz)} to ${trimNumber(result.range_max_hz)} Hz)`
      : result
      ? `Reduce ${result.project} peak displacement near ${trimNumber(result.peak_frequency_hz)} Hz (${mm(result.peak_magnitude_mm)} in ${result.revision}, limit ${trimNumber(result.limit_mm)} mm)`
      : '',
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const ok = description.trim().length >= 3 && project

  const submit = async (e) => {
    e.preventDefault()
    if (!ok) return setError('Write at least a few words describing what to investigate or change.')
    setSaving(true)
    try {
      const created = await api.createDemand({ project, description: description.trim(), revision: result?.revision })
      toast(`Demand ${created.id} created for ${created.project}`)
      onCreated?.(created)
      projectList.reload()   // open-demand counts in the sidebar and overview
      onClose()
      navigate(`/demands/${created.id}`)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog title={result ? 'Create demand from finding' : 'New manual demand'} onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        {result ? (
          <div className="notice stack">
            <div className="row"><span className="caption">Origin</span><span>{result.project}, {result.revision}</span><StatusBadge status={result.status} /></div>
            <div className="num">
              Peak {mm(result.peak_magnitude_mm)} at {hz(result.peak_frequency_hz)}; limit {trimNumber(result.limit_mm)} mm
              from {trimNumber(result.range_min_hz)} to {trimNumber(result.range_max_hz)} Hz
            </div>
            <div className="muted">Later revisions of {result.project} will show up in this demand's history automatically.</div>
          </div>
        ) : (
          <div className="stack">
            <span className="small" style={{ fontWeight: 500 }}>Project / component</span>
            <Menu label="Project" value={project} onChange={setProject} options={projects.map((p) => ({ value: p, label: p }))} />
          </div>
        )}
        <label className="field">
          Description: what should be investigated or changed
          <textarea value={description} onChange={(e) => { setDescription(e.target.value); setError('') }} autoFocus />
        </label>
        <div className="field-error" aria-live="polite">{error}</div>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!ok || saving}>{saving ? 'Creating…' : 'Create demand'}</button>
        </div>
      </form>
    </Dialog>
  )
}
