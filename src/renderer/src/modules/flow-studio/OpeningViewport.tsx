import { useEffect, useRef } from 'react'
import { useNodesInitialized, useReactFlow, useStore } from '@xyflow/react'
import { openingViewport } from './opening-viewport'

/**
 * Enquadra o fluxo quando ele abre (e quando se troca de fluxo): cabe na tela, mas sem descer do zoom
 * mínimo de leitura; num fluxo largo, abre no começo dele. Fica dentro do <ReactFlow>, no lugar do
 * `fitView`, que reduzia um fluxo largo até 20% e deixava os nós ilegíveis.
 */
export function OpeningViewport({ flowId }: { flowId: string }): null {
  const ready = useNodesInitialized()
  const width = useStore((s) => s.width)
  const height = useStore((s) => s.height)
  const { getNodes, getNodesBounds, setViewport } = useReactFlow()
  const framed = useRef<string | null>(null)
  useEffect(() => {
    if (!ready || !width || !height || framed.current === flowId) return
    const nodes = getNodes()
    if (!nodes.length) return
    framed.current = flowId
    void setViewport(openingViewport(getNodesBounds(nodes), { width, height }))
  }, [ready, width, height, flowId, getNodes, getNodesBounds, setViewport])
  return null
}
