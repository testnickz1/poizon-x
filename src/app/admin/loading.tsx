// Мгновенный скелет при переходах между вкладками: пока сервер читает базу, пользователь сразу видит отклик.
export default function Loading() {
  return (
    <div className="stack" aria-busy="true">
      <div className="card skeleton" style={{ height: 56 }} />
      <div className="card skeleton" style={{ height: 120 }} />
      <div className="card skeleton" style={{ height: 80 }} />
      <div className="card skeleton" style={{ height: 80 }} />
    </div>
  );
}
