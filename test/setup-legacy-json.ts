// A suíte monta os projetos em JSON (centenas de fixtures): ela roda no modo legado, em que o VVPost ainda abre e cria
// JSON. O produto é só `.obk` (open-backend/files.ts, legacyJsonAllowed); test/obk-only.test.ts confere sem este modo.
process.env['VVPOST_LEGACY_JSON'] = '1'
