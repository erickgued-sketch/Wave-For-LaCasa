import { fecha, fechaHora } from '../../shared/dominio';
import { Importe, useYo } from '../contexto';
import { EditorCampo } from '../formulario';
import { useCampos } from './campos';
import type { PropsSeccion } from './ficha';
import { irASeccion } from './ficha';

export function SeccionResumen({ f, guardar, edita }: PropsSeccion) {
  const c = useCampos(); const y = useYo(); const i = f.iniciativa; const x = f.fila; const coste = f.caso[0]?.coste_implantacion_cts ?? null; const E = ({ k }: { k: string }) => <EditorCampo d={c[k]!} valor={i[k]} guardar={guardar} soloLectura={!edita} />;
  const dato = (t: string, v: React.ReactNode, s?: string) => <div key={t}><dt>{t}</dt><dd>{s ? <button type="button" className="enlace" onClick={() => irASeccion(s)}>{v}</button> : v}</dd></div>;
  return <><dl className="datos">{dato('Próximo hito', x.proximo_hito ? `${x.proximo_hito.titulo} · ${fecha(x.proximo_hito.fecha)}` : 'Sin hitos pendientes', 'hitos')}{dato('Última actualización', x.actualizada ? fechaHora(x.actualizada) : 'Nunca', 'semanal')}{dato('Avance operativo', x.avance === null ? 'Sin plan' : `${Math.round(x.avance)} %`, 'cronograma')}{dato('Beneficio recurrente anual', <Importe v={x.r.recurrenteAnual} simbolo />, 'impactos')}{dato('Efecto puntual', <Importe v={x.r.puntualAnual} simbolo />, 'impactos')}{dato('Coste de implantación', <Importe v={coste} simbolo />, 'caso')}</dl>
    {/* Los componentes se crean aquí para que cada campo conserve su propio estado de guardado. */}
    <div className="dos-columnas"><div>{['problema', 'propuesta', 'resultado_esperado', 'alcance', 'exclusiones', 'indicador_inicial', 'apoyo_requerido', 'dependencias'].map((k) => <span key={k} className="celda-campo">{E({ k })}</span>)}</div>
      <div><h3>Personas</h3><div className="contenedor-campos">{['patrocinador_id', 'responsable_id', 'suplente_id', 'sostenimiento_id'].map((k) => <span key={k} className="celda-campo">{E({ k })}</span>)}<div className="campo lectura"><span className="etiqueta">Proponente</span><div className="valor">{y.persona(i.proponente_id)}</div></div></div>
        <h3>Clasificación</h3><div className="contenedor-campos">{['frente_id', 'tipo_beneficio', 'pais_id', 'centro_id', 'marca_id', 'canal_id', 'etiquetas'].map((k) => <span key={k} className="celda-campo">{E({ k })}</span>)}</div><h3>Fechas y estimación</h3><div className="contenedor-campos">{['fecha_analisis', 'fecha_inicio', 'fecha_fin', 'estimacion_cts'].map((k) => <span key={k} className="celda-campo">{E({ k })}</span>)}</div></div></div></>;
}
