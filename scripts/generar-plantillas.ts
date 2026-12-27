// Escribe en plantillas/ las cabeceras vacías que admite la importación. Uso: npm run plantillas
import { mkdir, writeFile } from 'node:fs/promises';
import { escribirCsv, PLANTILLAS_CSV } from '../src/shared/csv';
await mkdir('plantillas', { recursive: true });
for (const [tipo, p] of Object.entries(PLANTILLAS_CSV)) await writeFile(`plantillas/${tipo}.csv`, escribirCsv([p.columnas.map((c) => c.nombre)]));
