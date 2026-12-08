import { useState } from "react";
import { Copy, Sparkles } from "lucide-react";
import {
  SECRET_RECIPES,
  type SecretFormat,
  type SecretRecipe,
} from "@vvpost/core/secret-recipes";
import { Button, controlClass, useToast } from "../../design-system";
import { copyText } from "../../lib/clipboard";
import { t } from "../../i18n";

/** Rótulo de cada receita, na ordem do menu. */
const LABELS: Record<SecretFormat, string> = {
  hex: t("Hex (bytes aleatórios)"),
  base64url: t("Base64url (bytes aleatórios)"),
  base64: t("Base64 (bytes aleatórios)"),
  password: t("Senha (letras, dígitos e -_.~)"),
  // i18n-ignore-next-line: nome técnico, igual nos dois idiomas.
  uuid: "UUID v4",
  "hmac-sha256": t("HMAC-SHA256 (JWT HS256)"),
  "hmac-sha384": t("HMAC-SHA384 (JWT HS384)"),
  "hmac-sha512": t("HMAC-SHA512 (JWT HS512)"),
  aes: t("Chave AES (base64)"),
  rsa: t("Par RSA (chave privada em PEM)"),
  ec: t("Par EC (chave privada em PEM)"),
  ed25519: t("Par Ed25519 (chave privada em PEM)"),
};

const UNIT = {
  bytes: t("bytes"),
  chars: t("caracteres"),
  bits: t("bits"),
} as const;
const CURVE: Record<number, string> = {
  256: "P-256 (ES256)",
  384: "P-384 (ES384)",
  521: "P-521 (ES512)",
};

const sizeOf = (format: SecretFormat) =>
  (SECRET_RECIPES[format] as SecretRecipe).size;

export interface GenerateSecretProps {
  label: string;
  /** O valor gravado é um que o VVPost gerou: o botão vira Gerar outro (com confirmação). */
  rotate: boolean;
  /** Motivo de não poder gerar aqui (ambiente protegido, segredo da pessoa, Compartilhado); null libera. */
  blocked: string | null;
  onGenerate: (input: {
    format: SecretFormat;
    size?: number;
  }) => Promise<{ publicKey?: string } | null>;
}

/**
 * Gerar o valor de um segredo que o próprio projeto define: receita (bytes, senha, UUID, HMAC, AES, RSA, EC, Ed25519)
 * e tamanho. O valor vai direto para o cofre no main e nunca aparece aqui; de um par de chaves, só a pública volta.
 */
export function GenerateSecret({
  label,
  rotate,
  blocked,
  onGenerate,
}: GenerateSecretProps) {
  const notify = useToast();
  const [format, setFormat] = useState<SecretFormat>("hex");
  const [size, setSize] = useState<number | null>(
    sizeOf("hex")?.default ?? null,
  );
  const [busy, setBusy] = useState(false);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const spec = sizeOf(format);
  const valid =
    !spec ||
    (size !== null &&
      Number.isInteger(size) &&
      ("options" in spec
        ? spec.options.includes(size)
        : size >= spec.min && size <= spec.max));

  const pick = (next: SecretFormat) => {
    setFormat(next);
    setSize(sizeOf(next)?.default ?? null);
  };
  const run = async () => {
    setBusy(true);
    try {
      const r = await onGenerate({
        format,
        ...(spec && size !== null && { size }),
      });
      setPublicKey(r?.publicKey ?? null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="group"
      className="mt-3 flex flex-col gap-2 text-xs"
      aria-label={t("Geração de {label}", { label })}
    >
      <label className="flex min-w-0 flex-col gap-1">
        <span className="text-muted">{t("Tipo")}</span>
        <select
          className={controlClass}
          value={format}
          disabled={!!blocked || busy}
          onChange={(e) => pick(e.target.value as SecretFormat)}
        >
          {(Object.keys(LABELS) as SecretFormat[]).map((f) => (
            <option key={f} value={f}>
              {LABELS[f]}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-end gap-2">
        {spec && (
          <label className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-muted">
              {t("Tamanho ({unit})", { unit: UNIT[spec.unit] })}
            </span>
            {"options" in spec ? (
              <select
                className={controlClass}
                value={size ?? spec.default}
                disabled={!!blocked || busy}
                onChange={(e) => setSize(Number(e.target.value))}
              >
                {spec.options.map((o) => (
                  <option key={o} value={o}>
                    {format === "ec" ? CURVE[o] : o}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="number"
                className={controlClass}
                min={spec.min}
                max={spec.max}
                value={size ?? ""}
                disabled={!!blocked || busy}
                aria-invalid={!valid}
                title={t("De {min} a {max}", { min: spec.min, max: spec.max })}
                onChange={(e) =>
                  setSize(e.target.value === "" ? null : Number(e.target.value))
                }
              />
            )}
          </label>
        )}
        <Button
          size="sm"
          className={spec ? undefined : "ml-auto"}
          icon={<Sparkles size={14} aria-hidden />}
          disabled={!!blocked || busy || !valid}
          title={blocked ?? undefined}
          onClick={() => void run()}
        >
          {busy ? t("Gerando…") : rotate ? t("Gerar outro") : t("Gerar")}
        </Button>
      </div>
      <p className="text-muted">
        {blocked ??
          t(
            "Para chave que o próprio projeto define. O valor vai para o vault local sem aparecer na tela; credencial de serviço externo vem de quem emite.",
          )}
      </p>
      {publicKey && (
        <div className="flex flex-col gap-1" role="status">
          <span className="flex items-center gap-2 text-muted">
            {t("Chave pública (não é segredo)")}
            <Button
              size="sm"
              variant="ghost"
              icon={<Copy size={13} aria-hidden />}
              onClick={() =>
                void copyText(publicKey, t("Chave pública copiada")).then(
                  (m) => notify(m, "success"),
                  () => notify(t("Não deu para copiar."), "danger"),
                )
              }
            >
              {t("Copiar")}
            </Button>
          </span>
          <pre className="max-h-40 overflow-auto rounded-[var(--radius-control)] border border-border bg-elevated px-2 py-1.5 font-mono text-[11px] whitespace-pre-wrap break-all">
            {publicKey}
          </pre>
        </div>
      )}
    </div>
  );
}
