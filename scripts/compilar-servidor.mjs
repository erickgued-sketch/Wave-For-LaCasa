// Empaqueta el servidor y las órdenes de operación. Las dependencias se instalan aparte en la imagen.
import { build } from 'esbuild';
await build({
  entryPoints: { principal: 'src/server/principal.ts', migrar: 'src/server/migrar.ts', admin: 'src/server/admin.ts', vigilar: 'src/server/vigilar.ts' },
  outdir: 'dist/servidor', bundle: true, platform: 'node', target: 'node22', format: 'esm', packages: 'external', sourcemap: true, logLevel: 'info',
});
