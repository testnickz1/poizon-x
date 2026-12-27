'use client';
export default function Export({ rows }: { rows: (string | number)[][] }) {
  return (
    <button
      className="btn"
      onClick={() => {
        const csv = rows
          .map((row) =>
            row
              .map((x) => '"' + (typeof x === 'string' && /^\s*[=+@-]/.test(x) ? "'" : '') + String(x).replaceAll('"', '""') + '"')
              .join(';'),
          )
          .join('\r\n');
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
        link.download = 'poizon-x.csv';
        link.click();
        URL.revokeObjectURL(link.href);
      }}
    >
      Скачать CSV
    </button>
  );
}
