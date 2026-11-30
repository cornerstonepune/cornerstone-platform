// Draws any valid FlowerSpec variant. Nothing here knows a hibiscus from a lotus: every mesh is a placement from
// geometry/flower.ts, painted with the colour the spec gives it. Each part is its own mesh so hover, click,
// dissection and the revise game all work on part ids.
import { useMemo } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import type { FlowerSpec, Variant } from '../spec/types'
import { layout, type Placement } from '../geometry/flower'

interface Props {
  spec: FlowerSpec
  variant: Variant
  explode: number // 0 whole … 1 opened up
  locked: boolean // before the child has predicted: no turning or zooming
  hovered: string | null // part id under the pointer
  onHover: (part: string | null) => void
  onPick: (part: string) => void
}

// One geometry per shape, scaled per placement; a blade is a flattened ellipsoid.
const GEO = {
  sphere: new THREE.SphereGeometry(1, 32, 20),
  ellipsoid: new THREE.SphereGeometry(1, 24, 16),
  blade: new THREE.SphereGeometry(1, 24, 16),
  cylinder: new THREE.CylinderGeometry(1, 1, 1, 24),
}

export function Flower({ spec, variant, explode, locked, hovered, onHover, onPick }: Props) {
  const parts = useMemo(() => layout(variant, explode), [variant, explode])
  return (
    <Canvas camera={{ position: [0, 2.4, 6.5], fov: 40, near: 0.05, far: 100 }} dpr={[1, 2]}>
      <color attach="background" args={[variant.habitat.wash]} />
      <ambientLight intensity={0.55} />
      <directionalLight position={[4, 6, 5]} intensity={1.6} color={spec.palette.light} />
      <directionalLight position={[-4, 2, -4]} intensity={0.5} />
      <group position={[0, -0.4, 0]}>
        {parts.map((p) => (
          <PartMesh key={p.id} p={p} lit={hovered === p.part} highlight={spec.palette.highlight} onHover={onHover} onPick={onPick} />
        ))}
      </group>
      <OrbitControls enabled={!locked} enablePan={false} minDistance={2} maxDistance={14} target={[0, 0.5, 0]} makeDefault />
    </Canvas>
  )
}

function PartMesh({ p, lit, highlight, onHover, onPick }: { p: Placement; lit: boolean; highlight: string; onHover: (id: string | null) => void; onPick: (id: string) => void }) {
  const rotation = useMemo(() => new THREE.Euler(p.rotation[0], p.rotation[1], p.rotation[2], 'YXZ'), [p.rotation])
  return (
    <mesh
      geometry={GEO[p.shape]}
      position={p.position}
      rotation={rotation}
      scale={p.scale}
      onClick={(e) => {
        e.stopPropagation()
        onPick(p.part)
      }}
      onPointerOver={(e) => {
        e.stopPropagation()
        onHover(p.part)
        document.body.style.cursor = 'pointer'
      }}
      onPointerOut={() => {
        onHover(null)
        document.body.style.cursor = ''
      }}
    >
      <meshStandardMaterial
        color={p.color}
        roughness={0.7}
        transparent={p.opacity < 1}
        opacity={p.opacity}
        depthWrite={p.opacity >= 0.5}
        emissive={lit ? highlight : '#000000'}
        emissiveIntensity={lit ? 0.45 : 0}
      />
    </mesh>
  )
}
