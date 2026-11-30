// Lesson flow: predict → explore (turn, zoom, hover, click, open up, switch flower, revise game) → explain → summary,
// plus the educator view. Copied from prototypes/sun-earth-moon/src/App.tsx and adapted; the shape is the same.
import { useEffect, useMemo, useRef, useState } from 'react'
import specJson from './spec/flower.json'
import type { FlowerSpec, Prediction } from './spec/types'
import { validate } from './spec/validate'
import { isHit, revisePool, trueAnswer } from './spec/resolve'
import { countOf } from './geometry/flower'
import { Flower } from './scene/Flower'
import { appendEvidence, readEvidence, type Evidence } from './evidence'

const spec = specJson as FlowerSpec
const problems = validate(spec)

type Stage = 'predict' | 'explore' | 'explain' | 'done'
interface Game {
  target: string
  startedAt: number
  deadline: number
  round: number // 1-based
  hits: number
  last?: { part: string; ok: boolean }
}

export default function App() {
  if (problems.length) {
    return (
      <main className="panel">
        <h1 className="h2">This flower spec cannot be shown</h1>
        <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
      </main>
    )
  }
  return <Lesson />
}

function Lesson() {
  const [variantId, setVariantId] = useState(spec.defaultVariant)
  const [explode, setExplode] = useState(0)
  const [hovered, setHovered] = useState<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [stage, setStage] = useState<Stage>('predict')
  const [run, setRun] = useState(1)
  const [guess, setGuess] = useState<Record<string, string>>({})
  const [seen, setSeen] = useState<Record<string, string>>({})
  const [said, setSaid] = useState<Record<string, string>>({})
  const [noticed, setNoticed] = useState<Record<number, boolean>>({})
  const [game, setGame] = useState<Game | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [educator, setEducator] = useState(false)
  const [evidence, setEvidence] = useState<Evidence[]>(() => readEvidence())
  const label = useRef<HTMLDivElement>(null)
  const variant = spec.variants.find((v) => v.id === variantId)!
  const pool = useMemo(() => revisePool(spec, variant), [variant])
  const locked = stage === 'predict'
  const part = (id: string) => spec.parts.find((p) => p.id === id)!

  // The game clock: code judges time, not the child.
  const over = !!game && game.round > spec.revise.rounds
  useEffect(() => {
    if (!game || over) return
    const id = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(id)
  }, [game, over])
  useEffect(() => {
    if (game && !over && now >= game.deadline) answer(undefined)
  })

  const log = (rows: Evidence[]) => {
    appendEvidence(rows)
    setEvidence(readEvidence())
  }
  const at = () => new Date().toISOString()
  const lockGuesses = () => {
    log(spec.predictions.map((p) => ({ at: at(), run, kind: 'predict', prediction: p.id, option: guess[p.id] })))
    setStage('explore')
  }
  const finish = () => {
    log(spec.predictions.map((p) => ({ at: at(), run, kind: 'observe', prediction: p.id, option: seen[p.id], text: said[p.id] || undefined })))
    setStage('done')
    setGame(null)
  }
  const again = () => {
    setRun((r) => r + 1)
    setGuess({})
    setSeen({})
    setSaid({})
    setNoticed({})
    setStage('predict')
    setExplode(0)
    setVariantId(spec.defaultVariant)
    setGame(null)
  }

  const nextTarget = (last?: string) => {
    const choices = pool.filter((p) => p !== last)
    return choices[Math.floor(Math.random() * choices.length)] ?? pool[0]
  }
  const startGame = () => {
    setPicked(null)
    const t = Date.now()
    setGame({ target: nextTarget(), startedAt: t, deadline: t + spec.revise.seconds * 1000, round: 1, hits: 0 })
  }
  /** One round ends: by a click (part) or by the clock (undefined). Code judges, code scores, the row is appended. */
  function answer(clicked: string | undefined) {
    if (!game || over) return
    const ok = clicked ? isHit(spec, game.target, clicked) : false
    log([{ at: at(), run, kind: 'revise', variant: variant.id, part: game.target, clicked, ms: Date.now() - game.startedAt, correct: ok }])
    const hits = game.hits + (ok ? 1 : 0)
    if (game.round >= spec.revise.rounds) {
      setGame({ ...game, hits, round: game.round + 1, last: { part: game.target, ok } })
      return
    }
    const t = Date.now()
    setGame({ target: nextTarget(game.target), startedAt: t, deadline: t + spec.revise.seconds * 1000, round: game.round + 1, hits, last: { part: game.target, ok } })
  }
  const onPick = (id: string) => {
    if (game && !over) answer(id)
    else setPicked(id)
  }
  const switchVariant = (id: string) => {
    setVariantId(id)
    setPicked(null)
    if (game) setGame(null) // the pool changes with the flower; the child starts a fresh game
  }
  const popup = picked ? part(picked) : null
  const secondsLeft = game && !over ? Math.max(0, (game.deadline - now) / 1000) : 0

  return (
    <div className="app">
      <section
        className="stage"
        aria-label="3D flower"
        onPointerMove={(e) => {
          if (!label.current) return
          const r = e.currentTarget.getBoundingClientRect()
          label.current.style.transform = `translate(${e.clientX - r.left + 14}px, ${e.clientY - r.top + 18}px)`
        }}
      >
        <Flower spec={spec} variant={variant} explode={explode} locked={locked} hovered={hovered} onHover={setHovered} onPick={onPick} />
        <div ref={label} className={'hover-label' + (hovered && !game ? ' show' : '')} aria-hidden>
          {hovered ? part(hovered).name : ''}
        </div>
        <p className="habitat micro">Grows: {variant.habitat.name}</p>
        {locked && <p className="veil">Make your three guesses first. Then you can turn the flower and open it up.</p>}
        {game && !over && (
          <div className="card game-banner" role="status">
            <p className="eyebrow">Round {game.round} of {spec.revise.rounds} · {game.hits} right</p>
            <p className="h2">Click the <strong>{part(game.target).name.toLowerCase()}</strong></p>
            <div className="clock"><div className="clock-fill" style={{ width: `${(secondsLeft / spec.revise.seconds) * 100}%` }} /></div>
            {game.last && <p className="micro muted">Last: {part(game.last.part).name} · {game.last.ok ? <Tag ok>right</Tag> : <Tag ok={false}>missed</Tag>}</p>}
          </div>
        )}
        {popup && !game && (
          <aside className="card popup" role="dialog" aria-label={popup.name}>
            <header className="row between">
              <strong>{popup.name}</strong>
              <button className="btn quiet" onClick={() => setPicked(null)} aria-label="Close">×</button>
            </header>
            <p>{popup.does}</p>
            {countOf(variant, popup.id) > 0 && <p className="micro muted">This flower shows {countOf(variant, popup.id)} of these.</p>}
            <ul className="notice">{popup.notice.map((q) => <li key={q}>{q}</li>)}</ul>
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
              <label htmlFor="variant"><strong>Flower</strong></label>
              <select id="variant" className="field select" value={variantId} onChange={(e) => switchVariant(e.target.value)}>
                {spec.variants.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </div>
            {variant.absent.length > 0 && (
              <p className="micro muted">This flower has no {variant.absent.map((a) => part(a).name.toLowerCase()).join(', ')}. Look for what is missing.</p>
            )}
            <label htmlFor="explode" className="row between">
              <strong>Open it up</strong>
              <span className="muted micro">{explode === 0 ? 'whole flower' : explode === 1 ? 'fully open' : 'opening'}</span>
            </label>
            <input id="explode" type="range" min={0} max={1} step={0.01} value={explode} onChange={(e) => setExplode(Number(e.target.value))} />
            <div className="row wrap">
              <button className="btn" disabled title={spec.zoomOut.note}>{spec.zoomOut.label}</button>
              <span className="micro muted">{spec.zoomOut.note}</span>
            </div>
            <p className="micro muted">Drag to turn. Scroll to zoom. Hover a part for its name, click it to ask about it.</p>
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
            <button className="btn primary" onClick={() => { setStage('explain'); setGame(null) }}>I have looked. Now explain</button>
          </section>
        )}

        {stage === 'explore' && (
          <section className="card">
            <h2 className="h3">Revise · a game</h2>
            {!game && <p className="muted">A part's name appears. Click it on the flower within {spec.revise.seconds} seconds. {spec.revise.rounds} rounds, {pool.length} parts to find in this flower.</p>}
            {game && over && (
              <p>
                <strong>{game.hits} of {spec.revise.rounds}</strong> right on the {variant.name.toLowerCase()}.{' '}
                {game.hits === spec.revise.rounds ? 'Every part, in time.' : 'The ones you missed are the ones to click on next.'}
              </p>
            )}
            <div className="row">
              <button className="btn primary" onClick={startGame}>{game && !over ? 'Restart' : game ? 'Play again' : 'Start'}</button>
              {game && !over && <button className="btn" onClick={() => setGame(null)}>Stop</button>}
            </div>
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
            <h2 className="h3">What the flowers show</h2>
            <table className="table">
              <thead><tr><th>Question</th><th>Guessed</th><th>Saw</th><th>Is so</th></tr></thead>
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
          <summary>Not to scale. What is simplified, and why</summary>
          <table className="table">
            <thead><tr><th>What</th><th>Shown</th><th>Really</th><th>Why</th></tr></thead>
            <tbody>{spec.exaggerations.map((x) => <tr key={x.what}><td>{x.what}</td><td>{x.shown}</td><td>{x.real}</td><td>{x.why}</td></tr>)}</tbody>
          </table>
        </details>

        <details className="card quiet-card" open={educator} onToggle={(e) => setEducator((e.target as HTMLDetailsElement).open)}>
          <summary>Educator view · {evidence.length} evidence rows on this device</summary>
          <Summary rows={evidence} />
          <ReviseSummary rows={evidence} />
          <table className="table micro">
            <thead><tr><th>When</th><th>Run</th><th>Step</th><th>About</th><th>Chose / clicked</th><th>Said</th></tr></thead>
            <tbody>
              {evidence.slice().reverse().map((r, i) => (
                <tr key={i}>
                  <td>{r.at.slice(11, 19)}</td><td>{r.run}</td><td>{r.kind}</td>
                  <td>{r.kind === 'revise' ? `${r.part} on ${r.variant}` : r.prediction}</td>
                  <td>{r.kind === 'revise' ? `${r.clicked ?? 'time up'} · ${((r.ms ?? 0) / 1000).toFixed(1)}s ${r.correct ? '✓' : '✗'}` : r.option}</td>
                  <td>{r.text ?? ''}</td>
                </tr>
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
  for (const r of rows) if (r.kind !== 'revise') byRun.set(r.run, [...(byRun.get(r.run) ?? []), r])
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

/** Which parts the child finds and which they miss, counted from the revise rows. Worst first. */
function ReviseSummary({ rows }: { rows: Evidence[] }) {
  const byPart = new Map<string, { asked: number; hit: number }>()
  for (const r of rows) {
    if (r.kind !== 'revise' || !r.part) continue
    const s = byPart.get(r.part) ?? { asked: 0, hit: 0 }
    s.asked++
    if (r.correct) s.hit++
    byPart.set(r.part, s)
  }
  if (byPart.size === 0) return <p className="muted">No revise rounds yet.</p>
  const list = [...byPart].sort((a, b) => a[1].hit / a[1].asked - b[1].hit / b[1].asked)
  const worst = list[0]
  return (
    <div>
      <p>
        Revise: {list.reduce((n, [, s]) => n + s.asked, 0)} rounds. Most missed: <Tag ok={worst[1].hit === worst[1].asked}>{spec.parts.find((p) => p.id === worst[0])?.name}</Tag> ({worst[1].hit} of {worst[1].asked}).
      </p>
      <p className="micro muted">{list.map(([id, s]) => `${spec.parts.find((p) => p.id === id)?.name} ${s.hit}/${s.asked}`).join(' · ')}</p>
    </div>
  )
}
