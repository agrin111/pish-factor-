import type { ContractingInput, ContractingResult } from '@/lib/doc-calc';
import { CONTRACTING_COLUMNS, contractingDisplayRows, contractingFooter } from '@/lib/contracting-format';

/** جدول صورت وضعیت پیمانکاری (برگهٔ «Sheet4») برای نمای چاپی HTML */
export function ContractingTable({ data }: { data: { input: ContractingInput; result: ContractingResult } }) {
  const sections = contractingDisplayRows(data.input, data.result);
  const footer = contractingFooter(data.input, data.result);
  const totalWeight = CONTRACTING_COLUMNS.reduce((a, c) => a + c.weight, 0);
  const n = CONTRACTING_COLUMNS.length;
  return (
    <table className="od-table od-items od-contracting">
      <thead>
        <tr>
          {CONTRACTING_COLUMNS.map((col) => (
            <th key={col.key} style={{ width: `${((col.weight / totalWeight) * 100).toFixed(2)}%` }}>
              {col.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {sections.map((section, si) => (
          <SectionRows key={si} title={section.title} rows={section.rows} weight={section.weight} span={n} />
        ))}
      </tbody>
      <tfoot>
        {footer.map((line) => (
          <tr key={line.label} className={line.strong ? 'od-total' : undefined}>
            <td colSpan={n - 2}>{line.label}</td>
            <td colSpan={2} className="od-num" dir="ltr">
              {line.value}
            </td>
          </tr>
        ))}
      </tfoot>
    </table>
  );
}

function SectionRows({ title, rows, weight, span }: { title: string; rows: string[][]; weight: string; span: number }) {
  return (
    <>
      {title ? (
        <tr>
          <td colSpan={span} className="od-bar">
            {title}
          </td>
        </tr>
      ) : null}
      {rows.map((cells, ri) => (
        <tr key={ri}>
          {cells.map((cell, ci) => (
            <td key={ci} className={ci === 1 ? 'od-desc' : 'od-num'}>
              {cell}
            </td>
          ))}
        </tr>
      ))}
      <tr className="od-total">
        <td colSpan={span - 2}>وزن آهن آلات به کار برده شده</td>
        <td colSpan={2} className="od-num" dir="ltr">
          {weight}
        </td>
      </tr>
    </>
  );
}
