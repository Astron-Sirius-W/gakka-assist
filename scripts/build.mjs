import { build } from 'esbuild'

await build({
  entryPoints: {
    main: 'src/main/index.ts',
    preload: 'src/preload/index.ts',
    solver: 'src/main/solver-worker.ts',
  },
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  outdir: 'dist/desktop',
  outExtension: { '.js': '.cjs' },
  external: ['electron', 'better-sqlite3', 'exceljs'],
})
