import { useApp } from '../App.jsx'
import { criterionText } from '../format.js'

/** The review rule, always visible so every PASS/FAIL can be read against it. */
export default function CriterionBar() {
  const { criterion } = useApp()
  if (!criterion) return null
  return (
    <div className="criterion" role="note">
      <span className="caption">Review criterion</span>
      <span>{criterionText(criterion)}.</span>
      <span className="muted">Values above {criterion.range_max_hz} Hz are shown for context only. This is a data-review check, not a full safety assessment.</span>
    </div>
  )
}
