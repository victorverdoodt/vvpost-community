import type { ReactNode } from 'react'
import { chatBlocks, chatSpans } from './chat-markdown'

function Inline({ text }: { text: string }): ReactNode {
  return chatSpans(text).map((s, i) =>
    s.kind === 'code' ? (
      <code key={i} className="rounded bg-elevated px-1 font-mono text-[11.5px]">
        {s.text}
      </code>
    ) : s.kind === 'b' ? (
      <strong key={i} className="font-semibold">
        {s.text}
      </strong>
    ) : s.kind === 'i' ? (
      <em key={i}>{s.text}</em>
    ) : (
      <span key={i}>{s.text}</span>
    )
  )
}

/** A mensagem montada: o espaçamento entre blocos e as listas com marcador, como num chat. */
export function ChatText({ text }: { text: string }) {
  return (
    <div className="mt-0.5 flex flex-col gap-1.5 break-words text-[12.5px] leading-relaxed text-fg">
      {chatBlocks(text).map((b, i) =>
        b.kind === 'code' ? (
          <pre key={i} className="overflow-x-auto rounded bg-elevated px-2 py-1 font-mono text-[11.5px] leading-snug whitespace-pre select-text">
            {b.text}
          </pre>
        ) : b.kind === 'h' ? (
          <p key={i} className="font-semibold">
            <Inline text={b.text} />
          </p>
        ) : b.kind === 'p' ? (
          <p key={i} className="whitespace-pre-wrap select-text">
            <Inline text={b.text} />
          </p>
        ) : b.kind === 'ul' ? (
          <ul key={i} className="flex list-disc flex-col gap-0.5 pl-4 select-text">
            {b.items.map((item, j) => (
              <li key={j}>
                <Inline text={item} />
              </li>
            ))}
          </ul>
        ) : (
          <ol key={i} className="flex list-decimal flex-col gap-0.5 pl-4 select-text">
            {b.items.map((item, j) => (
              <li key={j}>
                <Inline text={item} />
              </li>
            ))}
          </ol>
        )
      )}
    </div>
  )
}
