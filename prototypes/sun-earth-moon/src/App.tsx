import { useEffect, useMemo, useState } from 'react'
import specJson from './spec/sun-earth-moon.json'
import type { CameraMode, Prediction, SceneSpec } from './spec/types'
import { validate } from './spec/validate'
import { presetDay, trueAnswer } from './physics/scene'
import { Scene } from './scene/Scene'
import { appendEvidence, readEvidence, type Evidence } from './evidence'

const spec = specJson as SceneSpec
const problems = validate(spec)

type Stage = 'predict' | 'explore' | 'explain' | 'done'
const CAMERAS: { id: CameraMode; label: string }[] = [
  { id: 'system', label: 'Whole system' },
  { id: 'earth', label: 'Earth' },
  { id: 'moon', label: 'Moon' },
  { id: 'from-earth', label: 'From Earth' },
]
const SPEEDS = [0.5, 3, 15] // days per second

export default function App() {
  if (problems.length) {
    return (
      <main className="panel">
        <h1 className="h2">This scene spec cannot be shown</h1>
        <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
      </main>
    )
  }
  return <Lesson />
}

function Lesson() {
  const [t, setT] = useState(spec.time.startDay)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(SPEEDS[1])
  const [camera, setCamera] = useState<CameraMode>('system')
  const [picked, setPicked] = useState<string | null>(null)
  const [stage, setStage] = useState<Stage>('predict')
  const [run, setRun] = useState(1)
  const [guess, setGuess] = useState<Record<string, string>>({})
  const [seen, setSeen] = useState<Record<string, string>>({})
  const [said, setSaid] = useState<Record<string, string>>({})
  const [noticed, setNoticed] = useState<Record<number, boolean>>({})
  const [educator, setEducator] = useState(false)
  const [evidence, setEvidence] = useState<Evidence[]>(() => readEvidence())
  const presetDays = useMemo(() => Object.fromEntries(spec.presets.map((p) => [p.id, presetDay(spec, p)])), [])
  const locked = stage === 'predict'

  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    let raf = 0
    const span = spec.time.endDay - spec.time.startDay
    const tick = (now: number) => {
      const dt = (now - last) / 1000
      last = now
      setT((x) => {
        const n = x + dt * speed
        return n > spec.time.endDay ? n - span : n
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed])

  const log = (rows: Evidence[]) => {
    appendEvidence(rows)
    setEvidence(readEvidence())
  }
  const lockGuesses = () => {
    log(spec.predictions.map((p) => ({ at: new Date().toISOString(), run, kind: 'predict', prediction: p.id, option: guess[p.id] })))
    setStage('explore')
  }
  const finish = () => {
    log(spec.predictions.map((p) => ({ at: new Date().toISOString(), run, kind: 'observe', prediction: p.id, option: seen[p.id], text: said[p.id] || undefined })))
    setStage('done')
    setPlaying(false)
  }
  const again = () => {
    setRun((r) => r + 1)
    setGuess({})
    setSeen({})
    setSaid({})
    setNoticed({})
    setStage('predict')
    setT(spec.time.startDay)
    setCamera('system')
    setPlaying(false)
  }
  const goTo = (presetId: string) => {
    const p = spec.presets.find((x) => x.id === presetId)!
    setT(presetDays[p.id])
    setPlaying(false)
    if (p.camera) setCamera(p.camera)
  }
  const hotspot = picked ? spec.hotspots.find((h) => h.body === picked) : null
  const month = Math.floor((t - spec.time.startDay) / 30.44) + 1

  return (
    <div className="app">
      <section className="stage" aria-label="3D scene">
        <Scene spec={spec} t={t} camera={camera} locked={locked} onPick={(id) => setPicked(id)} />
        {locked && <p className="veil">Make your three guesses first. Then the sky starts to move.</p>}
        {hotspot && (
          <aside className="card popup" role="dialog" aria-label={hotspot.title}>
            <header className="row between">
              <strong>{hotspot.title}</strong>
              <button className="btn quiet" onClick={() => setPicked(null)} aria-label="Close">×</button>
            </header>
            <p>{hotspot.does}</p>
            <ul className="notice">{hotspot.notice.map((q) => <li key={q}>{q}</li>)}</ul>
          </aside>
        )}
      </section>

      <aside className="panel">
        <header>
          <p className="eyebrow">Explore · {spec.explores}</p>
          <h1 className="h2">{spec.title}</h1>
        </header>

        {stage === 'predict' && (
          <section className="card">
            <h2 className="h3">1 · Predict</h2>
            <p className="muted">Nobody is marking this. A guess that turns out wrong is the most useful kind.</p>
            {spec.predictions.map((p) => (
              <Choice key={p.id} p={p} value={guess[p.id]} onChange={(v) => setGuess({ ...guess, [p.id]: v })} />
            ))}
            <button className="btn primary" disabled={spec.predictions.some((p) => !guess[p.id])} onClick={lockGuesses}>
              Lock my guesses and explore
            </button>
          </section>
        )}

        {stage !== 'predict' && (
          <section className="card controls">
            <div className="row between">
              <label htmlFor="time"><strong>Day {t.toFixed(0)}</strong> <span className="muted">· month {month}</span></label>
              <div className="row">
                <button className="btn" onClick={() => setPlaying((x) => !x)}>{playing ? 'Pause' : 'Play'}</button>
                {SPEEDS.map((s) => (
                  <button key={s} className={'chip' + (speed === s ? ' on' : '')} onClick={() => setSpeed(s)} aria-pressed={speed === s}>
                    {s}×
                  </button>
                ))}
              </div>
            </div>
            <input id="time" type="range" min={spec.time.startDay} max={spec.time.endDay} step={0.05} value={t}
              onChange={(e) => { setPlaying(false); setT(Number(e.target.value)) }} />
            <div className="row wrap">
              {CAMERAS.map((c) => (
                <button key={c.id} className={'chip' + (camera === c.id ? ' on' : '')} onClick={() => setCamera(c.id)} aria-pressed={camera === c.id}>
                  {c.label}
                </button>
              ))}
            </div>
            <div className="row wrap">
              <span className="muted">Jump to</span>
              {spec.presets.map((p) => (
                <button key={p.id} className="chip" onClick={() => goTo(p.id)}>{p.label}</button>
              ))}
            </div>
            <p className="micro muted">Drag to turn. Scroll to zoom. Click a body to ask about it.</p>
          </section>
        )}

        {stage === 'explore' && (
          <section className="card">
            <h2 className="h3">2 · Explore</h2>
            <ul className="todo">
              {spec.notice.map((q, i) => (
                <li key={q}>
                  <label>
                    <input type="checkbox" checked={!!noticed[i]} onChange={(e) => setNoticed({ ...noticed, [i]: e.target.checked })} /> {q}
                  </label>
                </li>
              ))}
            </ul>
            <button className="btn primary" onClick={() => { setStage('explain'); setPlaying(false) }}>I have looked. Now explain</button>
          </section>
        )}

        {stage === 'explain' && (
          <section className="card">
            <h2 className="h3">3 · Explain</h2>
            <p className="muted">{spec.explain.ask}</p>
            {spec.predictions.map((p) => (
              <div key={p.id} className="explain">
                <p className="micro muted">You guessed: {p.options.find((o) => o.id === guess[p.id])?.text}</p>
                <Choice p={{ ...p, ask: 'What did you see? ' + p.ask }} value={seen[p.id]} onChange={(v) => setSeen({ ...seen, [p.id]: v })} />
                <input className="field" placeholder="One line on what you saw (optional)" value={said[p.id] ?? ''} onChange={(e) => setSaid({ ...said, [p.id]: e.target.value })} />
              </div>
            ))}
            <div className="row">
              <button className="btn" onClick={() => setStage('explore')}>Look again</button>
              <button className="btn primary" disabled={spec.predictions.some((p) => !seen[p.id])} onClick={finish}>Finish</button>
            </div>
          </section>
        )}

        {stage === 'done' && (
          <section className="card">
            <h2 className="h3">What the sky does</h2>
            <table className="table">
              <thead><tr><th>Question</th><th>Guessed</th><th>Saw</th><th>Happens</th></tr></thead>
              <tbody>
                {spec.predictions.map((p) => {
                  const truth = trueAnswer(spec, p)
                  const text = (id?: string) => p.options.find((o) => o.id === id)?.text ?? '—'
                  return (
                    <tr key={p.id}>
                      <td>{p.ask}</td>
                      <td><Tag ok={guess[p.id] === truth}>{text(guess[p.id])}</Tag></td>
                      <td><Tag ok={seen[p.id] === truth}>{text(seen[p.id])}</Tag></td>
                      <td>{text(truth)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="muted">A guess that changed is learning. Ask your educator the question you still have.</p>
            <div className="row">
              <button className="btn" onClick={() => setStage('explore')}>Keep exploring</button>
              <button className="btn primary" onClick={again}>Start again</button>
            </div>
          </section>
        )}

        <details className="card quiet-card">
          <summary>Not to scale. What is exaggerated, and why</summary>
          <table className="table">
            <thead><tr><th>What</th><th>Shown</th><th>Really</th><th>Why</th></tr></thead>
            <tbody>{spec.exaggerations.map((x) => <tr key={x.what}><td>{x.what}</td><td>{x.shown}</td><td>{x.real}</td><td>{x.why}</td></tr>)}</tbody>
          </table>
        </details>

        <details className="card quiet-card" open={educator} onToggle={(e) => setEducator((e.target as HTMLDetailsElement).open)}>
          <summary>Educator view · {evidence.length} evidence rows on this device</summary>
          <Summary rows={evidence} />
          <table className="table micro">
            <thead><tr><th>When</th><th>Run</th><th>Step</th><th>Question</th><th>Chose</th><th>Said</th></tr></thead>
            <tbody>
              {evidence.slice().reverse().map((r, i) => (
                <tr key={i}><td>{r.at.slice(11, 19)}</td><td>{r.run}</td><td>{r.kind}</td><td>{r.prediction}</td><td>{r.option}</td><td>{r.text ?? ''}</td></tr>
              ))}
            </tbody>
          </table>
        </details>
      </aside>
    </div>
  )
}

function Choice({ p, value, onChange }: { p: Prediction; value?: string; onChange: (v: string) => void }) {
  return (
    <fieldset className="choice">
      <legend>{p.ask}</legend>
      {p.options.map((o) => (
        <label key={o.id} className={'option' + (value === o.id ? ' on' : '')}>
          <input type="radio" name={p.id} value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} /> {o.text}
        </label>
      ))}
    </fieldset>
  )
}

function Tag({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <span className={'tag ' + (ok ? 'pos' : 'warn')}>{children}</span>
}

/** Code counts what matters: how many guesses that were wrong became right observations. */
function Summary({ rows }: { rows: Evidence[] }) {
  const byRun = new Map<number, Evidence[]>()
  for (const r of rows) byRun.set(r.run, [...(byRun.get(r.run) ?? []), r])
  let runs = 0, moved = 0, stuck = 0, knew = 0
  for (const rs of byRun.values()) {
    if (!rs.some((r) => r.kind === 'observe')) continue
    runs++
    for (const p of spec.predictions) {
      const truth = trueAnswer(spec, p)
      const g = rs.find((r) => r.kind === 'predict' && r.prediction === p.id)?.option
      const s = rs.find((r) => r.kind === 'observe' && r.prediction === p.id)?.option
      if (g === truth) knew++
      else if (s === truth) moved++
      else stuck++
    }
  }
  if (!runs) return <p className="muted">No finished run yet.</p>
  return (
    <p>
      <strong>{runs}</strong> finished run{runs === 1 ? '' : 's'}. Wrong guess → right observation: <Tag ok>{moved}</Tag>. Already knew: {knew}. Still off after looking: <Tag ok={stuck === 0}>{stuck}</Tag>.
    </p>
  )
}
