// Draws any valid SceneSpec. Nothing here knows about the Sun, Earth or Moon by name beyond what the spec says;
// every position and spin comes from physics/scene.ts.
import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, Line, OrbitControls, Stars } from '@react-three/drei'
import * as THREE from 'three'
import type { Body, CameraMode, SceneSpec } from '../spec/types'
import { placed, positions, type Placed } from '../physics/scene'
import { normalize, orbitPosition, rad, sub, type Vec3 } from '../physics/orbit'

interface Props {
  spec: SceneSpec
  t: number
  camera: CameraMode
  locked: boolean // before the child has predicted: no orbiting the camera
  onPick: (bodyId: string) => void
}

export function Scene({ spec, t, camera, locked, onPick }: Props) {
  const pos = placed(spec, t)
  return (
    <Canvas shadows camera={{ position: [0, 38, 50], fov: 45, near: 0.05, far: 600 }} dpr={[1, 2]}>
      <color attach="background" args={[spec.palette.space]} />
      <ambientLight intensity={0.07} />
      <Stars radius={250} depth={60} count={2500} factor={3} fade />
      <SunLight spec={spec} t={t} />
      {spec.bodies.map((b) => (
        <Planet key={b.id} body={b} at={pos[b.id]} axisColor={spec.palette.axis} label={camera !== 'from-earth'} onPick={onPick} />
      ))}
      {spec.bodies
        .filter((b) => b.orbit)
        .map((b) => (
          <OrbitPath key={b.id} body={b} parent={pos[b.orbit!.around].position} />
        ))}
      <CameraRig spec={spec} t={t} mode={camera} locked={locked} />
    </Canvas>
  )
}

/** Parallel sunlight aimed at the Earth, with a shadow camera just big enough for the Earth–Moon pair. */
function SunLight({ spec, t }: { spec: SceneSpec; t: number }) {
  const light = useRef<THREE.DirectionalLight>(null!)
  const target = useMemo(() => new THREE.Object3D(), [])
  const p = positions(spec, t)
  const lit = spec.bodies.find((b) => b.spinPerDay)?.id ?? spec.bodies[1].id
  const sun = spec.bodies.find((b) => b.emissive)!.id
  const dir = normalize(sub(p[lit], p[sun]))
  const reach = (spec.bodies.find((b) => b.orbit?.around === lit)?.orbit?.a ?? 2) * 1.5
  const from: Vec3 = [p[lit][0] - dir[0] * reach * 2, p[lit][1] - dir[1] * reach * 2, p[lit][2] - dir[2] * reach * 2]
  useEffect(() => {
    light.current.target = target
  }, [target])
  return (
    <>
      <directionalLight
        ref={light}
        position={from}
        intensity={2.4}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={0.5}
        shadow-camera-far={reach * 4}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <primitive object={target} position={p[lit]} />
    </>
  )
}

function Planet({ body, at, axisColor, label, onPick }: { body: Body; at: Placed; axisColor: string; label: boolean; onPick: (id: string) => void }) {
  const tilt = rad(body.axialTiltDeg ?? 0)
  const mark = useMemo(() => new THREE.Color(body.color).multiplyScalar(0.3), [body.color])
  return (
    <group position={at.position}>
      <group rotation={[0, 0, tilt]}>
        <mesh
          rotation={[0, at.spin, 0]}
          castShadow={!body.emissive}
          receiveShadow={!body.emissive}
          onClick={(e) => {
            e.stopPropagation()
            onPick(body.id)
          }}
          onPointerOver={() => (document.body.style.cursor = 'pointer')}
          onPointerOut={() => (document.body.style.cursor = '')}
        >
          <sphereGeometry args={[body.radius, 48, 48]} />
          {body.emissive ? <meshBasicMaterial color={body.color} /> : <meshStandardMaterial color={body.color} roughness={0.95} />}
          {body.faceMark && (
            <mesh position={[0, 0, body.radius * 0.9]}>
              <sphereGeometry args={[body.radius * 0.3, 16, 16]} />
              <meshStandardMaterial color={mark} roughness={1} />
            </mesh>
          )}
        </mesh>
        {body.axialTiltDeg != null && (
          <mesh>
            <cylinderGeometry args={[body.radius * 0.015, body.radius * 0.015, body.radius * 2.8, 8]} />
            <meshBasicMaterial color={axisColor} transparent opacity={0.5} />
          </mesh>
        )}
      </group>
      {label && (
        <Html position={[0, body.radius + 0.4, 0]} center className="label" zIndexRange={[10, 0]}>
          {body.name}
        </Html>
      )}
    </group>
  )
}

function OrbitPath({ body, parent }: { body: Body; parent: Vec3 }) {
  const o = body.orbit!
  const pts = useMemo(() => Array.from({ length: 257 }, (_, k) => orbitPosition(o, (o.periodDays * k) / 256)), [o])
  return (
    <group position={parent}>
      <Line points={pts} color={body.color} transparent opacity={0.35} lineWidth={1} />
    </group>
  )
}

/** Where the camera starts for a mode: the whole system from above, or a body seen from its sunward side, a little
 *  above and to one side, so the lit face and any shadow on it are in view. */
function startPosition(mode: CameraMode, target: Vec3, sun: Vec3, reach: number): Vec3 {
  if (mode === 'system') return [0, 38, 50]
  const toSun = normalize(sub(sun, target))
  const side: Vec3 = normalize([toSun[2], 0, -toSun[0]]) // perpendicular to the Sun direction, in the orbit plane
  const d = mode === 'earth' ? reach * 1.4 : reach * 0.55
  return [
    target[0] + toSun[0] * d * 0.8 + side[0] * d * 0.5,
    target[1] + d * 0.45,
    target[2] + toSun[2] * d * 0.8 + side[2] * d * 0.5,
  ]
}

/** Follows the chosen body; 'from-earth' stands on the Earth and looks at the Moon. */
function CameraRig({ spec, t, mode, locked }: { spec: SceneSpec; t: number; mode: CameraMode; locked: boolean }) {
  const controls = useRef<any>(null)
  const { camera } = useThree()
  const prev = useRef<CameraMode | null>(null)
  const p = positions(spec, t)
  const earth = spec.bodies.find((b) => b.id === 'earth')!
  const moonReach = spec.bodies.find((b) => b.orbit?.around === 'earth')?.orbit?.a ?? 4
  useFrame(() => {
    const cam = camera as THREE.PerspectiveCamera
    const target: Vec3 = mode === 'system' ? [0, 0, 0] : mode === 'moon' ? p.moon : p.earth
    if (mode === 'from-earth') {
      const d = normalize(sub(p.moon, p.earth))
      const r = earth.radius * 1.03
      cam.position.set(p.earth[0] + d[0] * r, p.earth[1] + d[1] * r, p.earth[2] + d[2] * r)
      cam.up.set(0, 1, 0)
      cam.lookAt(p.moon[0], p.moon[1], p.moon[2])
      if (cam.fov !== 30) {
        cam.fov = 30
        cam.updateProjectionMatrix()
      }
      prev.current = mode
      return
    }
    if (cam.fov !== 45) {
      cam.fov = 45
      cam.updateProjectionMatrix()
    }
    const c = controls.current
    if (!c) return
    if (prev.current !== mode) {
      const o = startPosition(mode, target, p.sun, moonReach)
      cam.position.set(o[0], o[1], o[2])
      prev.current = mode
    } else {
      cam.position.x += target[0] - c.target.x
      cam.position.y += target[1] - c.target.y
      cam.position.z += target[2] - c.target.z
    }
    c.target.set(target[0], target[1], target[2])
    c.update()
  })
  return <OrbitControls ref={controls} enabled={mode !== 'from-earth' && !locked} enablePan={false} makeDefault />
}
