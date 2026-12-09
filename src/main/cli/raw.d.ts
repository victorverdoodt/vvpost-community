/** `import texto from './arquivo?raw'`: o Vite (electron-vite, o build do CLI e o Vitest) entrega o arquivo como texto. */
declare module '*?raw' {
  const text: string
  export default text
}
