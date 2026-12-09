import type {
  PluginChatInfo,
  PluginChatSetupStep,
  PluginChatStep,
} from "@shared/ipc";
import { t } from "../../i18n";

/** O preparo ainda pede algo: algum passo não está feito. Sem lista, a integração se dá por pronta. */
export function setupPending(
  setup: readonly PluginChatSetupStep[] | undefined,
): boolean {
  return !!setup?.some((s) => !s.done);
}

/** Há quanto tempo a etapa roda, curto para caber no topo da conversa ("agora", "4 min", "1 h 12 min"). */
export function elapsed(since: string | undefined, now: number): string | null {
  const start = since ? Date.parse(since) : NaN;
  if (!Number.isFinite(start)) return null;
  const min = Math.floor(Math.max(0, now - start) / 60_000);
  if (min < 1) return t("agora");
  if (min < 60) return t("{n} min", { n: min });
  const h = Math.floor(min / 60);
  return min % 60 ? t("{h} h {m} min", { h, m: min % 60 }) : t("{h} h", { h });
}

/** A etapa em curso (ou a que falhou) e a posição dela na esteira, para o leitor de tela e a dica. */
export function stepSummary(steps: readonly PluginChatStep[]): string | null {
  const i = steps.findIndex(
    (s) => s.state === "current" || s.state === "failed",
  );
  if (i < 0)
    return steps.length && steps.every((s) => s.state === "done")
      ? t("Todas as etapas feitas")
      : null;
  const s = steps[i]!;
  return s.state === "failed"
    ? t("Falhou em {label} (etapa {n} de {total})", {
        label: s.label,
        n: i + 1,
        total: steps.length,
      })
    : t("Em {label} (etapa {n} de {total})", {
        label: s.label,
        n: i + 1,
        total: steps.length,
      });
}

/** A chave de um chat de plugin no balão: cada plugin com chat ganha a própria aba. */
export const chatKey = (c: Pick<PluginChatInfo, "pluginId" | "pageId">) =>
  `chat:${c.pluginId}/${c.pageId}`;
