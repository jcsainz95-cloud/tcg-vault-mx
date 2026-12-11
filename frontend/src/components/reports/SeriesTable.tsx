/** Tabla equivalente de una gráfica (va dentro de `TableFold`): encabezados reales, números alineados, desplazamiento lateral propio. */
export function SeriesTable({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="w-full min-w-[320px] border-collapse text-sm" data-testid="series-table">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={h + i} scope="col" className={`border-b border-border-strong px-2 py-1.5 text-xs font-medium text-muted ${i === 0 ? 'text-left' : 'text-right'}`}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, ri) => (
          <tr key={ri} className="border-b border-border">
            {r.map((c, i) => (i === 0 ? <th key={i} scope="row" className="px-2 py-1.5 text-left font-normal">{c}</th> : <td key={i} className="tabular px-2 py-1.5 text-right font-mono text-xs">{c}</td>))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
