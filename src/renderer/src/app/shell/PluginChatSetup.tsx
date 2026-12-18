import { CircleCheck, Circle } from "lucide-react";
import type { PluginChatInfo, PluginChatSetupStep } from "@shared/ipc";
import { Button } from "../../design-system";
import { navigate } from "../../lib/navigate";
import { pluginPanelId } from "../../panels/plugin-panels";
import { openDoc } from "../workspace/docs";
import { t } from "../../i18n";

/** Pede ao app o seletor da pasta de trabalho (o mesmo do Abrir pasta da tela inicial). */
export const OPEN_WORKSPACE = "vvpost:open-workspace";

/**
 * O que falta para a integração funcionar (chat.threads em `setup`, com o conector conferido pelo app): um passo por
 * linha, com o estado em palavras e o botão que leva aonde resolver. Fica no balão no lugar das conversas até tudo estar
 * feito; cada leitura da lista (a cada refreshSeconds) atualiza os passos.
 */
export function PluginChatSetup({
  chat,
  setup,
  onRetry,
}: {
  chat: PluginChatInfo;
  setup: PluginChatSetupStep[];
  onRetry(): void;
}) {
  const left = setup.filter((s) => !s.done).length;
  const run = (a: NonNullable<PluginChatSetupStep["action"]>) => {
    if (a.doc)
      openDoc({
        kind: "plugin-doc",
        pluginId: chat.pluginId,
        pageId: chat.pageId,
        docId: a.doc,
        title: a.label,
      });
    else if (a.route)
      navigate({
        module: pluginPanelId(chat.pluginId, chat.pageId),
        route: a.route,
      });
    else if (a.import) navigate({ module: "import-export" });
    else if (a.workspace) window.dispatchEvent(new Event(OPEN_WORKSPACE));
    // Ligar o túnel do MCP aqui mesmo; o túnel leva alguns segundos, e a próxima leitura da lista mostra o passo feito.
    else if (a.relay) void window.vvpost.setMcpRelay(true).finally(onRetry);
  };
  return (
    <div className="flex min-h-0 flex-col gap-1.5">
      <p className="text-[12px] text-fg">
        {t("Para usar o {name}, falta {n} passo.", {
          name: chat.title,
          n: left,
          plural: "Para usar o {name}, faltam {n} passos.",
        })}
      </p>
      <ol
        aria-label={t("Preparo de {name}", { name: chat.title })}
        className="flex min-h-0 flex-col gap-1 overflow-auto"
      >
        {setup.map((s) => (
          <li key={s.id} className="flex items-start gap-2 rounded px-1 py-1">
            {s.done ? (
              <CircleCheck
                size={14}
                className="mt-px shrink-0 text-success"
                aria-hidden
              />
            ) : (
              <Circle
                size={14}
                className="mt-px shrink-0 text-warning"
                aria-hidden
              />
            )}
            <span className="min-w-0 flex-1">
              <span className="block text-[12.5px] text-fg">
                {s.label}{" "}
                <span className={s.done ? "text-success" : "text-warning"}>
                  · {s.done ? t("pronto") : t("falta")}
                </span>
              </span>
              {s.detail && !s.done && (
                <span className="block text-[11px] break-words text-muted">
                  {s.detail}
                </span>
              )}
            </span>
            {s.action && !s.done && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => run(s.action!)}
              >
                {s.action.label}
              </Button>
            )}
          </li>
        ))}
      </ol>
      <div className="flex justify-end">
        <Button size="sm" variant="secondary" onClick={onRetry}>
          {t("Conferir de novo")}
        </Button>
      </div>
    </div>
  );
}
