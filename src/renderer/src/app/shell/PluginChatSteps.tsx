import { useEffect, useState } from "react";
import type { PluginChatStep } from "@shared/ipc";
import { cx } from "../../design-system";
import { elapsed, stepSummary } from "./plugin-chat-view";

const DOT: Record<PluginChatStep["state"], string> = {
  done: "bg-success",
  current: "bg-info animate-pulse motion-reduce:animate-none",
  failed: "bg-danger",
  todo: "bg-border",
};
const LABEL: Record<PluginChatStep["state"], string> = {
  done: "text-muted",
  current: "font-semibold text-fg",
  failed: "font-semibold text-danger",
  todo: "text-faint",
};

/**
 * Em que ponto da esteira a execução está (chat.thread em `steps`): as etapas em linha, a atual em destaque e há quanto
 * tempo ela roda. O tempo anda sozinho a cada 30 s, sem reler a conversa.
 */
export function PluginChatSteps({
  steps,
}: {
  steps: PluginChatStep[] | undefined;
}) {
  const [now, setNow] = useState(() => Date.now());
  const live = !!steps?.some((s) => s.state === "current" && s.since);
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [live]);
  if (!steps?.length) return null;
  const summary = stepSummary(steps);
  return (
    <ol
      aria-label={summary ?? undefined}
      title={summary ?? undefined}
      className="flex shrink-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-[11px]"
    >
      {steps.map((s, i) => {
        const time = s.state === "current" ? elapsed(s.since, now) : null;
        return (
          <li
            key={`${i}:${s.label}`}
            className="flex items-center gap-1"
            aria-current={s.state === "current" ? "step" : undefined}
          >
            {i > 0 && <span aria-hidden className="h-px w-2 bg-border" />}
            <span
              aria-hidden
              className={cx("h-1.5 w-1.5 shrink-0 rounded-full", DOT[s.state])}
            />
            <span className={LABEL[s.state]}>{s.label}</span>
            {time && <span className="text-muted tabular-nums">· {time}</span>}
          </li>
        );
      })}
    </ol>
  );
}
