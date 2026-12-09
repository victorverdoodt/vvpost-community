import { useEffect, useRef, useState } from 'react'

/** Quanto tempo o segundo clique vale depois do primeiro. */
export const CONFIRM_MS = 4000

/**
 * O segundo clique das ações caras ou sem volta (recusar, cancelar: `confirm` na ação do plugin). O primeiro clique
 * arma a ação e troca o rótulo pela frase de confirmação; o segundo, dentro de 4 s, roda. Sem `confirm`, roda direto.
 */
export function useConfirmClick() {
  const [armed, setArmed] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )
  const disarm = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setArmed(null)
  }
  /** Devolve true quando a ação deve rodar agora. */
  const click = (id: string, confirm: string | undefined): boolean => {
    if (!confirm || armed === id) {
      disarm()
      return true
    }
    if (timer.current) clearTimeout(timer.current)
    setArmed(id)
    timer.current = setTimeout(() => {
      timer.current = null
      setArmed(null)
    }, CONFIRM_MS)
    return false
  }
  return { armed, click, disarm }
}
