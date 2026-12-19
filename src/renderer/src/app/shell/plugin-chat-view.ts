import type {
  PluginChatInfo,
  PluginChatThread,
  PluginChatSetupStep,
  PluginChatStep,
  PluginNativeOutcome,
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

/** O aviso do chat depois de mandar ou agir: o tom separa "foi" de "não foi", e `copy` fica num bloco com Copiar. */
export interface ChatNotice {
  text: string;
  tone: NonNullable<PluginNativeOutcome["tone"]>;
  copy?: { label?: string; text: string };
  /** A branch que a resposta trouxe: o aviso oferece trocar para ela (só no Git da raiz, o do painel Git). */
  /** path: a branch veio para o repositório do job, fora do Git do workspace aberto; merged: e já entrou na atual. */
  branch?: { name: string; project?: string; path?: string; merged?: true };
}

/** O aviso de uma resposta de plugin (ação, chat, menu); null quando ela não diz nada. */
export function noticeOf(
  v: PluginNativeOutcome,
  fallback?: string | null,
): ChatNotice | null {
  const received = v.received as
    | {
        branch?: string;
        project?: string;
        path?: string;
        into?: string;
        merged?: boolean;
        mergeError?: string;
      }
    | undefined;
  const branch = received?.branch;
  // Trazer para o projeto num clique só: o app já juntou (ou diz por que não), e isso vale mais que o texto do plugin.
  if (branch && received?.merged) {
    // No Git de outra pasta (o repositório do job), o aviso diz qual e oferece abrir esse Git no painel.
    if (received.path)
      return {
        text: t(
          "{branch} entrou em {into} no repositório {path}: o Explorador já mostra o que chegou.",
          { branch, into: received.into ?? "", path: received.path },
        ),
        tone: "success",
        ...(v.copy && { copy: v.copy }),
        branch: { name: branch, path: received.path, merged: true },
      };
    return {
      text: t("{branch} entrou em {into}: o Explorador já mostra o que chegou.", {
        branch,
        into: received.into ?? "",
      }),
      tone: "success",
      ...(v.copy && { copy: v.copy }),
    };
  }
  const text =
    received?.mergeError ??
    v.message ??
    (branch
      ? t("A branch {branch} está no repositório.", { branch })
      : v.review
        ? t("A revisão abriu no painel Git.")
        : (fallback ?? null));
  if (!text && !v.copy && !branch) return null;
  return {
    text: text ?? "",
    tone: received?.mergeError ? "warning" : (v.tone ?? "success"),
    ...(v.copy && { copy: v.copy }),
    ...(branch && {
      branch: {
        name: branch,
        ...(received?.project && { project: received.project }),
        ...(received?.path && { path: received.path }),
      },
    }),
  };
}

/**
 * A mensagem que pede a ação numa conversa que espera a pessoa: a última pergunta aberta, senão a última mensagem que não
 * é dela (a do agente ou do plugin, a que os botões da conversa respondem). Abrir pelo "esperam você" cai nela.
 */
export function askTarget(
  messages: readonly { id: string; me?: boolean; open?: boolean }[],
): string | null {
  for (let i = messages.length - 1; i >= 0; i--)
    if (messages[i]!.open) return messages[i]!.id;
  for (let i = messages.length - 1; i >= 0; i--)
    if (!messages[i]!.me) return messages[i]!.id;
  return null;
}

/** A primeira conversa que espera a pessoa, na ordem dos chats do balão (a central primeiro). */
export function firstWaiting<C extends Pick<PluginChatInfo, "pluginId" | "pageId">>(
  chats: readonly C[],
  threadsOf: (chat: C) => readonly { id: string; waiting?: boolean }[] | undefined,
): { chat: C; threadId: string } | null {
  for (const chat of chats) {
    const th = threadsOf(chat)?.find((x) => x.waiting);
    if (th) return { chat, threadId: th.id };
  }
  return null;
}

// O identificador da lista é local à Central. Só o id original atravessa o IPC do plugin.
export const BUILDER_THREAD_PREFIX = 'vvbuilder/'
export function centralThreads(local: PluginChatThread[], builder: PluginChatThread[]) {
  const priority = (th: PluginChatThread) => th.waiting ? 0 : th.tone === 'running' ? 1 : 2
  return [...local, ...builder.filter(th => th.id !== 'relay-pareamento')
    .map(th => ({ ...th, id: BUILDER_THREAD_PREFIX + th.id }))]
    .sort((a, b) => priority(a) - priority(b))
}
