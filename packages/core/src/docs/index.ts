// Documentação rica por nível da hierarquia (projeto, conector, endpoint, request). Chunk
// carregado sob demanda pelo app, pelo CLI e pelo MCP: nada daqui pesa no cold start.
export { DocsError, ENDPOINT_ORIGIN, generateDocumentation, type GenerateDocsOptions, type GeneratedDocs } from './build'
export { DOC_HIDE_PARTS, HIDE_KINDS, splitDirectiveOptions, type DirectiveOptions } from './directive-options'
export { renderDocFragment, renderDocMarkdown, slugBase, type DocFragment } from './markdown'
export {
  composeDocumentation,
  DEFAULT_DOCS_SOURCE,
  DOC_DIRECTIVES,
  DOCS_STARTER_SOURCE,
  DOCS_CONFIG_FILE,
  extractSection,
  listDocsFiles,
  loadDocsProject,
  markdownSections,
  sectionRanges,
  normalizeRel,
  parseDocsConfig,
  locateDocFile,
  readDocText,
  readDocsLogo,
  resolveWorkspaceFile,
  shiftHeadings,
  workspaceWritePath,
  writeDocsPage,
  writeDocsProject,
  type ComposedDocs,
  type ComposeOptions,
  type DocDiagnostic,
  type DocsMarkdownFile,
  listTranslations,
  type TranslationStatus,
  type DocsProject
} from './compose'
export type * from './model'
export { extendsOf, extendsPath, isSharedPath, mergeExtends, ExtendsError, type ExtendsRead, type MergedPage, type PageSection, type SectionOrigin } from './extends'
export { blankHeader, headerKey, headerList, pageHeader, type PageHeader } from './page-header'
export { checkDesignCss, designImageRefs, loadDesignCss, loadDesignMarkup, type DesignFigures, type DesignSources } from './design-files'
export { docTypesNow, figureViews, loadDocTypes, pageDocType, resolveDocType, setPluginDocTypes, type PluginDocType } from './doc-types'
export { mergeTypeOutput, readTypeOutput, TYPE_OUTPUT_FIELDS, typeOutputConfig, type TypeOutput } from './type-output'
export { isPluginPath, pluginDocFolders, pluginFilePath, setPluginDocFolders } from './plugin-files'
export { designMarkdownToHtml, fillDesignTemplate, type DesignMarkup } from './design-markdown'
export { loadRequirements, renderRequirementMarkdown, requirementOf, requirementProofs, requirementsDrift, requirementsOf, type Requirement, type RequirementProof } from './requirements'
export { headerPages, loadHeaderPages, pageTitle, parsePageListQuery, renderPageList, selectPages, PageListError, type HeaderPage, type PageListQuery } from './page-list'
export { affectsExists, decisionsDrift, type AffectsCatalog } from './decisions'
export { affectsKey, proposalFor, proposalsDrift, proposalsOf, type Proposal } from './proposals'
export { contentHash, isStaleTranslation, stampTranslation } from './translation-mark'
export { createTranslation, markTranslationCurrent, type CreateTranslationInput } from './translations'
export {
  DEFAULT_DOCS_LANGUAGE,
  languageName,
  normalizeLanguage,
  parseTranslation,
  sameLanguage,
  stripTranslationMark,
  translatedLanguages,
  translationPath,
  translationSource
} from './languages'
export { escapeHtml, fillPlaceholders, printLayout, type PrintBrand, type PrintContext, type PrintLayout } from './theme'
export {
  applyDocTemplate,
  BUILTIN_DOC_TEMPLATES,
  DOC_TEMPLATE_SUFFIX,
  docTemplateFileName,
  listDocTemplates,
  parseDocTemplate,
  saveDocTemplate,
  type DocTemplate,
  type DocTemplateOrigin
} from './templates'
export { AGENT_EDIT_MARK, AGENT_EDIT_RULE, AGENT_RULE_FILES, AGENT_SNIPPET_MARK, CLAUDE_IMPORTS_AGENTS, agentRuleTarget, agentSnippetFile, ensureClaudeImportsAgents, codeRepoRoot, docsAgentGuide, docsAgentSnippet, installAgentSnippet, type AgentSnippetContext } from './guide'
export {
  DIAGRAM_ORIGIN,
  DIAGRAMS_DIR,
  diagramFileName,
  readDiagram,
  splitDiagramOrigin,
  writeDiagram,
  type DiagramOrigin,
  type WriteDiagramInput
} from './diagram-files'
export { markdownFileName, readMarkdownFile, writeMarkdownFile, type WriteMarkdownInput } from './markdown-files'
export { deleteDocsFile, renameDocsFile } from './doc-files'
export { sharedInheritors, type Inheritor } from './inheritors'
export {
  MAX_WIDGET_BYTES,
  WIDGET_FENCE,
  ARTIFACT_FILE,
  WIDGET_FILE,
  WIDGET_USAGE,
  WidgetError,
  parseWidgetArgs,
  widgetBlock,
  widgetInputTag,
  widgetNetworkUses,
  widgetTitle,
  type WidgetArgs
} from './widgets'
