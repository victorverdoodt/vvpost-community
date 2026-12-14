import type { AriaLabelConfig } from '@xyflow/react'
import { t } from '../../i18n'

/**
 * Os textos que o React Flow põe no canvas (botões de zoom e descrições para leitor de tela), no idioma da interface.
 * Sem isto os botões saem em inglês ("Zoom In") em qualquer idioma. Usado no Flow Studio e no editor de diagramas.
 */
export function canvasAriaLabels(): Partial<AriaLabelConfig> {
  return {
    'node.a11yDescription.default': t('Enter ou espaço seleciona o nó. Delete remove e Esc cancela.'),
    'node.a11yDescription.keyboardDisabled': t('Enter ou espaço seleciona o nó; as setas movem. Delete remove e Esc cancela.'),
    'edge.a11yDescription.default': t('Enter ou espaço seleciona a ligação. Delete remove e Esc cancela.'),
    'controls.ariaLabel': t('Zoom do canvas'),
    'controls.zoomIn.ariaLabel': t('Aproximar'),
    'controls.zoomOut.ariaLabel': t('Afastar'),
    'controls.fitView.ariaLabel': t('Ajustar à tela'),
    'minimap.ariaLabel': t('Minimapa'),
    'handle.ariaLabel': t('Alça de ligação')
  }
}
