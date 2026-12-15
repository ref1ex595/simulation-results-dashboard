import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api.js'
import { useApp } from '../App.jsx'
import { hz, mm, mmNumber, rangeText, trimNumber } from '../format.js'
import { BusyButton, Dialog, Menu, StatusBadge } from './ui.jsx'

/**
 * Raise a demand. With `result` it comes from that finding (origin is recorded);
 * without, it is a manual demand and the engineer picks the project.
 * Submit is never greyed out: pressing it explains what is missing, under the field.
 */
export default function CreateDemandDialog({ result, projects = [], onClose, onCreated }) {
  const { toast, projects: projectList } = useApp()
  const navigate = useNavigate()
  const [project, setProject] = useState(result?.project ?? projects[0] ?? '')
  const [description, setDescription] = useState(
    result && result.peak_frequency_hz === null
      ? `Investigate inconclusive ${result.project} result in ${result.revision} (no samples to assess from ${trimNumber(result.range_min_hz)} to ${trimNumber(result.range_max_hz)} Hz)`
      : result
      // Stored text: plain spaces, not the non-breaking ones used on screen.
      ? `Reduce ${result.project} peak displacement near ${trimNumber(result.peak_frequency_hz)} Hz (${mmNumber(result.peak_magnitude_mm)} mm in ${result.revision}, limit ${trimNumber(result.limit_mm)} mm)`
      : '',
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const field = useRef(null)
  const busy = useRef(false)       // a ref, so two fast Ctrl+Enters can't both get through
  const closed = useRef(false)     // closed while saving: don't jump to the new demand later

  const submit = async (close) => {
    if (busy.current) return
    const text = description.trim()
    if (text.length < 3) {
      setError('Describe what should be investigated or changed, in a few words.')
      field.current?.focus()
      return
    }
    busy.current = true
    setSaving(true)
    try {
      const created = await api.createDemand({ project, description: text, revision: result?.revision })
      // Created on the server either way, so the user hears about it even if they closed the dialog.
      toast(`Demand ${created.id} created for ${created.project}`, 'success')
      onCreated?.(created)
      projectList.reload()   // open-demand counts in the sidebar and overview
      if (closed.current) return
      close()
      navigate(`/demands/${created.id}`)
    } catch (err) {
      if (closed.current) return
      setError(err.status === 409
        ? `${err.message} Open that demand instead, or resolve it first.`
        : `${err.message} Check that the server is running, then try again.`)
    } finally {
      busy.current = false
      if (!closed.current) setSaving(false)
    }
  }

  return (
    <Dialog title={result ? 'Create demand from this finding' : 'New manual demand'} onClose={onClose}
      onCloseStart={() => { closed.current = true }} width={560}>
      {(close) => (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); submit(close) }} noValidate>
          {result ? (
            <div className="notice stack tight">
              <div className="row tight"><span className="caption muted">Origin</span><span>{result.project}, {result.revision}</span><StatusBadge status={result.status} /></div>
              <div className="num">
                Peak {mm(result.peak_magnitude_mm)} at {hz(result.peak_frequency_hz)}; limit {trimNumber(result.limit_mm)}&nbsp;mm
                from {rangeText(result.range_min_hz, result.range_max_hz)}
              </div>
              <div className="muted">Later revisions of {result.project} show up in this demand&apos;s history automatically.</div>
            </div>
          ) : (
            <div className="field">
              <span className="field-label" id="project-label">Project</span>
              <div><Menu label="Project" value={project} onChange={setProject} options={projects.map((p) => ({ value: p, label: p }))} /></div>
            </div>
          )}
          <div className="field">
            <label className="field-label" htmlFor="demand-description">What should be investigated or changed</label>
            <textarea
              id="demand-description" ref={field} data-autofocus value={description} spellCheck
              aria-invalid={error ? 'true' : undefined} aria-describedby="demand-error"
              onChange={(e) => { setDescription(e.target.value); setError('') }}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(close) } }}
            />
            <div id="demand-error" className={`field-error${error ? ' on' : ''}`} aria-live="polite">{error}</div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn outline" onClick={close}>Cancel</button>
            <BusyButton type="submit" busy={saving} busyLabel="Creating…">Create demand</BusyButton>
          </div>
        </form>
      )}
    </Dialog>
  )
}
